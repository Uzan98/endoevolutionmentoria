-- Meus casos: o aluno apresenta um caso clínico (história, dente, radiografias e fotos)
-- e discute com o mentor. Cada caso é privado: só o aluno dono e a equipe (mentores) veem.
--
-- * cases: o caso. Dono, horários e situação controlados pelo servidor.
-- * case_messages: a discussão do caso. Imutável pela API (sem UPDATE), horário e remetente do servidor.
-- * case_files: imagens do caso ou de uma mensagem, guardadas no bucket privado "casos"
--   em <aluno>/<caso>/<arquivo>; o app mostra por links assinados que expiram.
-- * case_reads: até onde cada pessoa leu cada caso (não lidos).
-- Os ids são sempre uuid (nada de id em texto escolhido pelo cliente).

-- ---------------------------------------------------------------- casos
create table public.cases (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 5 and 120),
  tooth text check (tooth is null or char_length(tooth) <= 40),
  description text not null check (char_length(btrim(description)) between 10 and 6000),
  status text not null default 'aberto' check (status in ('aberto', 'concluido')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), -- última atividade (mensagem, imagem ou situação)
  closed_at timestamptz
);
create index cases_student_idx on public.cases (student_id, updated_at desc);

create function private.cases_server_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.student_id := auth.uid();
      new.created_at := now();
      new.updated_at := now();
      new.status := 'aberto';
      new.closed_at := null;
    end if;
  else
    -- dono e data de criação nunca mudam
    new.id := old.id;
    new.student_id := old.student_id;
    new.created_at := old.created_at;
    if auth.uid() is not null then
      new.updated_at := now();
      if new.status is distinct from old.status then
        new.closed_at := case when new.status = 'concluido' then now() else null end;
      end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.cases_server_fields() from public, anon, authenticated;
create trigger cases_server_fields before insert or update on public.cases
  for each row execute function private.cases_server_fields();

alter table public.cases enable row level security;
create policy "casos: o aluno vê os seus, o mentor vê todos" on public.cases for select to authenticated
  using (student_id = auth.uid() or private.is_mentor());
-- só alunos abrem casos (o mentor responde)
create policy "casos: aluno abre caso próprio" on public.cases for insert to authenticated
  with check (student_id = auth.uid() and not private.is_mentor());
create policy "casos: dono ou mentor atualizam" on public.cases for update to authenticated
  using (student_id = auth.uid() or private.is_mentor())
  with check (student_id = auth.uid() or private.is_mentor());
create policy "casos: dono ou mentor excluem" on public.cases for delete to authenticated
  using (student_id = auth.uid() or private.is_mentor());
revoke all on public.cases from anon;
revoke update, truncate on public.cases from authenticated;
grant update (status) on public.cases to authenticated; -- pela API só a situação muda (concluir/reabrir)

-- ---------------------------------------------------------------- discussão
create table public.case_messages (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade, -- dono do caso (copiado pelo servidor)
  sender_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index case_messages_case_idx on public.case_messages (case_id, created_at);
create index case_messages_student_idx on public.case_messages (student_id);

create function private.case_messages_server_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.student_id := (select c.student_id from public.cases c where c.id = new.case_id);
  if auth.uid() is not null then
    new.created_at := now();
    new.sender_id := auth.uid();
  end if;
  return new;
end $$;
revoke execute on function private.case_messages_server_fields() from public, anon, authenticated;
create trigger case_messages_server_fields before insert on public.case_messages
  for each row execute function private.case_messages_server_fields();

-- mensagem nova = atividade no caso (ordena a lista)
create function private.case_touch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.cases set updated_at = greatest(updated_at, new.created_at) where id = new.case_id;
  return null;
end $$;
revoke execute on function private.case_touch() from public, anon, authenticated;
create trigger case_messages_touch after insert on public.case_messages
  for each row execute function private.case_touch();

alter table public.case_messages enable row level security;
create policy "casos/mensagens: participantes leem" on public.case_messages for select to authenticated
  using (student_id = auth.uid() or private.is_mentor());
create policy "casos/mensagens: participantes escrevem" on public.case_messages for insert to authenticated
  with check (sender_id = auth.uid() and (student_id = auth.uid() or private.is_mentor()));
revoke all on public.case_messages from anon;
revoke update, delete, truncate on public.case_messages from authenticated;

-- ---------------------------------------------------------------- imagens
create table public.case_files (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  message_id uuid references public.case_messages (id) on delete cascade, -- null = imagem do caso
  student_id uuid not null references public.profiles (id) on delete cascade, -- dono do caso (copiado pelo servidor)
  uploaded_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  path text not null unique,
  width int check (width is null or width between 1 and 10000),
  height int check (height is null or height between 1 and 10000),
  created_at timestamptz not null default now()
);
create index case_files_case_idx on public.case_files (case_id);
create index case_files_student_idx on public.case_files (student_id);

create function private.case_files_server_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.student_id := (select c.student_id from public.cases c where c.id = new.case_id);
  if new.message_id is not null
     and not exists (select 1 from public.case_messages m where m.id = new.message_id and m.case_id = new.case_id) then
    raise exception 'mensagem de outro caso';
  end if;
  -- o arquivo precisa estar na pasta do caso: <aluno>/<caso>/<nome>.<jpg|png|webp>
  if new.path !~ ('^' || new.student_id::text || '/' || new.case_id::text || '/[A-Za-z0-9_-]{1,64}\.(jpg|png|webp)$') then
    raise exception 'caminho de arquivo inválido';
  end if;
  if auth.uid() is not null then
    new.uploaded_by := auth.uid();
    new.created_at := now();
  end if;
  return new;
end $$;
revoke execute on function private.case_files_server_fields() from public, anon, authenticated;
create trigger case_files_server_fields before insert on public.case_files
  for each row execute function private.case_files_server_fields();
create trigger case_files_touch after insert on public.case_files
  for each row execute function private.case_touch();

alter table public.case_files enable row level security;
create policy "casos/imagens: participantes veem" on public.case_files for select to authenticated
  using (student_id = auth.uid() or private.is_mentor());
create policy "casos/imagens: participantes anexam" on public.case_files for insert to authenticated
  with check (uploaded_by = auth.uid() and (student_id = auth.uid() or private.is_mentor()));
revoke all on public.case_files from anon;
revoke update, delete, truncate on public.case_files from authenticated; -- somem junto com o caso

-- ---------------------------------------------------------------- leituras
create table public.case_reads (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  case_id uuid not null references public.cases (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (user_id, case_id)
);
create function private.case_reads_server_time() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.last_read_at := now();
  end if;
  return new;
end $$;
revoke execute on function private.case_reads_server_time() from public, anon, authenticated;
create trigger case_reads_server_time before insert or update on public.case_reads
  for each row execute function private.case_reads_server_time();

alter table public.case_reads enable row level security;
create policy "casos/leituras: as próprias" on public.case_reads for select to authenticated
  using (user_id = auth.uid());
create policy "casos/leituras: marcar caso visível" on public.case_reads for insert to authenticated
  with check (user_id = auth.uid()
    and exists (select 1 from public.cases c where c.id = case_id and (c.student_id = auth.uid() or private.is_mentor())));
create policy "casos/leituras: atualizar as próprias" on public.case_reads for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.case_reads from anon;
revoke delete, truncate on public.case_reads from authenticated;

-- ---------------------------------------------------------------- arquivos (Storage, bucket privado)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('casos', 'casos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- pode mexer na pasta <aluno>/<caso>/ quem participa do caso
create function private.can_use_case_folder(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cases c
    where c.student_id::text = split_part(p_name, '/', 1)
      and c.id::text = split_part(p_name, '/', 2)
      and (c.student_id = auth.uid() or private.is_mentor())
  );
$$;
revoke execute on function private.can_use_case_folder(text) from public, anon;
grant execute on function private.can_use_case_folder(text) to authenticated;

create policy "casos: ver imagens dos próprios casos" on storage.objects for select to authenticated
  using (bucket_id = 'casos' and private.can_use_case_folder(name));
create policy "casos: enviar imagens nos próprios casos" on storage.objects for insert to authenticated
  with check (bucket_id = 'casos' and private.can_use_case_folder(name)
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_-]{1,64}\.(jpg|png|webp)$');
-- apagar: participantes do caso, ou a própria pasta do aluno (para limpar ao excluir o caso)
create policy "casos: apagar imagens dos próprios casos" on storage.objects for delete to authenticated
  using (bucket_id = 'casos' and (private.can_use_case_folder(name) or split_part(name, '/', 1) = auth.uid()::text));

-- ---------------------------------------------------------------- tempo real
alter publication supabase_realtime add table public.cases, public.case_messages, public.case_files;

-- ---------------------------------------------------------------- notificações
alter table public.notification_prefs add column cases boolean not null default true;

create trigger push_case after insert on public.cases
  for each row execute function private.push_on_insert('case');
create trigger push_case_message after insert on public.case_messages
  for each row execute function private.push_on_insert('case_message');

-- número no ícone do app: mensagens do chat + novidades nos casos
create or replace function public.push_unread_count(p_user uuid) returns integer
language sql stable security definer set search_path = '' as $$
  with me as (
    select exists (select 1 from public.profiles p where p.id = p_user and p.role = 'mentor') as mentor
  )
  select
    (select count(*)::int
       from public.messages m
       left join public.chat_reads r on r.user_id = p_user and r.student_id = m.student_id
      where m.sender_id <> p_user
        and m.created_at > coalesce(r.last_read_at, '-infinity')
        and (m.student_id = p_user or (select mentor from me)))
  + (select count(*)::int
       from public.case_messages m
       left join public.case_reads r on r.user_id = p_user and r.case_id = m.case_id
      where m.sender_id <> p_user
        and m.created_at > coalesce(r.last_read_at, '-infinity')
        and (m.student_id = p_user or (select mentor from me)))
  + (select count(*)::int
       from public.cases c
       left join public.case_reads r on r.user_id = p_user and r.case_id = c.id
      where (select mentor from me) and c.student_id <> p_user and r.case_id is null);
$$;
revoke execute on function public.push_unread_count(uuid) from public, anon, authenticated;
grant execute on function public.push_unread_count(uuid) to service_role;

notify pgrst, 'reload schema';

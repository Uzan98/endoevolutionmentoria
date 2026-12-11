# Endo Evolution · Plataforma da mentoria

Área de membros com video-aulas organizadas em módulos. Versão de demonstração (MVP) para apresentar ao cliente.

## Rodar localmente

```bash
npm install
npm run dev
```

Abra http://localhost:5173. O site já aponta para o Supabase do projeto (arquivo `.env`). Acessos de demonstração (senha `demo123`):

| Perfil | E-mail |
| --- | --- |
| Aluna | aluna@endoevolution.com |
| Mentor | mentor@endoevolution.com |

A tela de login tem botões que preenchem esses dados.

## O que a demonstração tem

**Área do aluno**
- Login com rotas protegidas.
- Início: progresso geral, módulo atual, "continue de onde parou", próximos encontros ao vivo, anotações.
- Módulos: lista com status e uma barra por aula (largura = duração da aula).
- Página da aula: player (YouTube, Vimeo ou .mp4), marcar como concluída (automático ao fim de um .mp4), próxima aula, materiais em PDF, anotações pessoais.
- Encontros ao vivo: agenda com link da sala.
- Fórum de dúvidas: perguntas por módulo/aula, busca, filtros (sem resposta, resolvidas, minhas), respostas com destaque para o mentor, "marcar como solução", votos e notificação quando alguém responde. Cada aula mostra as dúvidas ligadas a ela.
- Meus casos (`/casos`): o aluno envia um caso clínico (título, dente, história e até 6 radiografias ou fotos) e discute com o mentor no próprio caso, com imagens também nos comentários. Situação do caso (aguardando o mentor, mentor respondeu, concluído), concluir e reabrir, excluir, contador de novidades no menu e no sino.
- Falar com o mentor (`/mensagens`): chat em tempo real com a equipe, com "digitando…", "online agora", "Visto", contador de não lidas no menu, aviso na tela e no sino quando chega mensagem.
- Meu perfil: dados pessoais e troca de senha.
- Layout próprio para celular (menu em tela cheia).

**Início do mentor** (a página inicial quando o mentor entra)
- Indicadores: alunos ativos nos últimos 7 dias, progresso médio da turma, aulas concluídas na semana (comparando com a anterior) e pendências.
- "Precisa da sua atenção": conversas aguardando, dúvidas sem resposta (as mais antigas primeiro) e alunos parados ou que não começaram, com atalho para mandar mensagem.
- Ritmo da turma (aulas concluídas por semana, 8 semanas, com tabela), onde a turma está (quantos concluíram cada módulo), aulas que mais geram dúvidas e próximo encontro.
- Lista de alunos com progresso, módulo atual, última atividade e situação pelo ritmo de estudo: em dia (aula concluída nos últimos 7 dias), atenção (8 a 14), parado (mais de 14), não começou.
- O último acesso é gravado pelo servidor (`marcar_acesso`, no máximo a cada 10 min); o aluno não consegue alterar essa data.

**Painel do mentor** (`/admin`, só para o perfil mentor)
- Criar, editar, excluir e reordenar módulos e aulas; colar o link do vídeo com pré-visualização; anexar materiais.
- Alunos: progresso de cada aluno, cadastro de novos alunos.
- Encontros: agendar e remover.
- Fórum: contador no menu com as dúvidas que ainda não têm resposta do mentor; o mentor pode responder, marcar solução e moderar (excluir).
- Casos dos alunos (`/casos`): aba "Aguardando você" com os casos novos ou com comentário sem resposta; também entram no "Aguardando você" do início.
- Mensagens: caixa de entrada com uma conversa por aluno (as que aguardam resposta ficam no topo), busca por nome e atalho "Enviar mensagem" na lista de alunos.
- Cadastrar aluno envia um convite por e-mail (função `convidar-aluno` no Supabase); o aluno cria a senha pelo link.

## Modo escuro

- Por padrão segue o modo do aparelho ("Sistema"). O botão de lua/sol na barra do topo alterna na hora, e **Meu perfil → Aparência** tem Sistema / Claro / Escuro (a escolha fica salva no navegador).
- O tema é aplicado por um script no `index.html` antes da tela aparecer (sem piscar branco).
- Cores: variáveis no `:root` de `src/styles.css`; a paleta escura fica no bloco `:root[data-theme="dark"]`. Áreas que já são escuras nos dois modos (menu lateral, card da aula, login) usam `--mint-brand`.

## Chat com o mentor (Supabase Realtime)

- **Banco:** `supabase/migrations/20261120000004_chat.sql` e `..._05_chat_server_time.sql`. Tabela `messages` (uma conversa por aluno; mensagens não podem ser editadas nem apagadas pela API; remetente e horário definidos pelo servidor) e `chat_reads` (até onde cada pessoa leu, para não lidas e "Visto").
- **Regras:** o aluno só lê e escreve na própria conversa; o mentor vê e responde todas. Testado pela API: outro aluno não lê, não escreve e não marca leitura na conversa alheia; visitante sem login não vê nada.
- **Tempo real:** mensagens e leituras chegam por Postgres Changes (o Realtime aplica as mesmas regras do banco). "Digitando…" e presença usam canais privados (`chat:<id do aluno>` e `equipe-online`), com regras em `realtime.messages`. Ao reconectar ou voltar para o app, a conversa é buscada de novo, então nada se perde se a internet cair.
- **Código:** `src/chat.tsx` (conexão e estado) e `src/pages/Messages.tsx` (tela). Links nas mensagens só viram link se forem `http(s)`.
- **Limites do plano gratuito:** 200 conexões simultâneas e 2 milhões de mensagens Realtime por mês, folgado para uma turma de mentoria.

## Meus casos (casos clínicos)

- **Banco:** `supabase/migrations/20261211000001_cases.sql`. Tabelas `cases` (o caso), `case_messages` (a discussão; não pode ser editada pela API), `case_files` (imagens) e `case_reads` (até onde cada pessoa leu). Ids sempre uuid gerados no servidor; dono, remetente e horários definidos pelo servidor. Pela API só a situação do caso muda (concluir/reabrir).
- **Regras:** cada caso é visto só pelo aluno dono e pelos mentores. Só alunos abrem casos; aluno e mentor comentam, concluem, reabrem e excluem. Testado pela API: outro aluno não lê, não comenta, não muda a situação, não exclui e não vê nem envia imagens do caso alheio; visitante sem login não vê nada.
- **Imagens:** bucket privado `casos` no Storage (só JPG/PNG/WebP, até 8 MB), pasta `<aluno>/<caso>/`. O app recomprime cada foto para JPEG de até 2200 px antes de enviar, o que deixa leve e **remove os metadados (EXIF, GPS)**. As imagens aparecem por links assinados que expiram em 1 hora. Ao excluir o caso, o app apaga as imagens junto.
- **LGPD:** o formulário pede que o aluno confirme que tirou nome, rosto e documentos do paciente do texto e das imagens.
- **Código:** `src/cases.tsx` (dados, tempo real, envio de imagens), `src/pages/Cases.tsx` (lista e novo caso), `src/pages/CaseDetail.tsx` (caso e discussão), `src/components/CaseMedia.tsx` (escolha de imagens, galeria, ampliar).

## Notificações push

- **O que avisa:** mensagem nova no chat (aluno ↔ equipe), caso clínico novo (para o mentor) e comentário em um caso, resposta a uma dúvida do fórum, dúvida nova (para o mentor), aula nova (para os alunos) e encontro ao vivo 1 h antes e no início. Tocar na notificação abre a tela certa. O número de mensagens e novidades nos casos não lidas aparece no ícone do app.
- **Onde funciona:** Android e computador (Chrome, Edge, Firefox, Safari no Mac), no navegador ou no app instalado. **iPhone/iPad: só no app instalado** (iOS 16.4+), porque é uma regra da Apple.
- **Ativar:** Meu perfil → Notificações (ou o convite dentro do chat). Cada pessoa escolhe o que quer receber. Ao sair da conta, o aparelho para de receber as notificações dela.
- **Como funciona:** gatilhos no banco (`supabase/migrations/20261120000006_push.sql`) chamam a Edge Function `enviar-push` via pg_net, sem atrasar quem gravou. Os lembretes de encontro saem por um agendamento (pg_cron, a cada 5 min), e cada lembrete sai uma vez só. A função criptografa e envia pelo padrão Web Push (`supabase/functions/enviar-push/webpush.ts`, sem bibliotecas externas) e apaga os aparelhos que não existem mais. O tratamento no aparelho fica em `public/push-sw.js`.
- **Segredos:** a chave privada VAPID e o segredo do gatilho ficam só nos segredos da função (`VAPID_PRIVATE_JWK`, `PUSH_HOOK_SECRET`) e no Vault (`push_hook_secret`). No site vai só a chave pública (`VITE_VAPID_PUBLIC_KEY` no `.env`). Se trocar as chaves, todos precisam ativar de novo (o app refaz sozinho ao abrir, se a permissão já tiver sido dada).
- **Custo:** zero. Usa os serviços de push gratuitos do Google, Apple e Mozilla.

## App no celular (PWA)

A plataforma é um app instalável:

- **Android (Chrome):** aparece o convite "Instalar o app" no início (e no menu "Mais"); um toque instala.
- **iPhone (Safari):** o convite explica: Compartilhar → Adicionar à Tela de Início.
- Abre em tela cheia, com ícone próprio, barra de status verde e atalhos (Módulos, Fórum, Encontros) ao segurar o ícone no Android.
- Funciona offline (tudo menos os vídeos, que precisam de internet); um aviso aparece quando cai a conexão.
- No celular: barra de abas inferior, busca e notificações na barra superior, vídeo da aula preso no topo ao rolar, formulários abrindo de baixo para cima, campos com 16px (sem zoom no iPhone) e respeito ao entalhe e à barra de gestos.

Arquivos: `vite.config.ts` (manifesto e service worker via vite-plugin-pwa), `public/icons/`, `public/screenshots/`, `src/lib/pwa.ts`.

## Banco de dados e login (Supabase)

A plataforma usa o Supabase (projeto `ENDOEVOLUTION`, região us-east-1) para login, banco e regras de segurança.

- **Configuração:** `.env` tem a URL do projeto e a chave **pública** (publishable). A chave secreta nunca vai para o site.
- **Estrutura do banco:** `supabase/migrations/` (tabelas e regras RLS: aluno só altera os próprios dados; só o mentor mexe no conteúdo; visitante sem login não vê nada além da vitrine de módulos). Funções auxiliares ficam no esquema `private`, fora da API. Security Advisor sem alertas, exceto a proteção contra senhas vazadas, que exige o plano Pro (ligar em Authentication → Policies ao migrar).
- **Função de servidor:** `supabase/functions/convidar-aluno/` (cadastro de aluno pelo mentor, com convite por e-mail).
- **Conteúdo e contas de demonstração:** `supabase/seed.sql`, gerado por `npm run seed:gen` a partir de `src/data/`.
- **Antes de uma apresentação:** rode `supabase/reset-demo-data.sql` no SQL Editor do Supabase para desfazer o que as contas de demonstração fizeram.
- **Antes de liberar para alunos reais:** rode `supabase/remove-demo.sql` (apaga as contas de demonstração) e mude `VITE_DEMO_LOGIN=false` no `.env`.
- **Cópia local:** o app guarda os dados da última visita no aparelho; abre na hora e funciona sem internet (só leitura). A cópia é apagada ao sair.

## Antes de ir para produção (pendências)

- **E-mails:** o Supabase envia pelo Resend (SMTP `smtp.resend.com`, limite de 30/h no Supabase; 3.000/mês e 100/dia no plano gratuito do Resend). Modelos em português em `supabase/templates/` (aplicar com `python3 scripts/email-templates.py --apply`). **Pendente:** registrar o domínio, verificá-lo no Resend e trocar o remetente provisório `onboarding@resend.dev` (que só entrega para o dono da conta Resend) por `nao-responda@<domínio>`.
- **Vídeos:** os vídeos de exemplo são clipes de domínio público. Troque pelos links reais (de preferência Vimeo ou Panda Video, com proteção por domínio).
- **Pagamento:** ainda não integrado (Stripe ou Hotmart/Kiwify liberando o acesso automaticamente).
- **LGPD:** política de privacidade e termos de uso. Os dados ficam nos EUA (região do projeto); isso precisa constar na política.
- **Contas no nome do cliente:** ver `.claude/skills/publicar-demo` e a conversa sobre transferência da Vercel e do Supabase.

## Estrutura

```
src/
  data/seed.ts         conteúdo inicial: módulos, aulas, alunos, encontros
  store.tsx            camada de dados (Supabase + cópia local para abrir rápido e offline)
  lib/supabase.ts      cliente do Supabase
  lib/                 formatação (datas, durações) e leitura de links de vídeo
  components/          Shell (menu), VideoPlayer, LessonStrip (barra de aulas), ícones
  pages/               Login, Home, Modules, ModulePage, LessonPage, Meetings, Profile, Admin
  styles.css           todo o visual (tokens no :root)
public/materiais/      PDFs de apoio
public/img/            dente translúcido em alta resolução (efeitos em src/components/ToothArt.tsx)
docs/ROTEIRO.md        passo a passo de como a plataforma foi construída e próximos passos
.claude/skills/        skills do projeto para o Claude Code continuar o trabalho
```

## Publicar

`npm run build` gera a pasta `dist/`. Funciona em Vercel (`vercel.json` incluso) ou Netlify (`public/_redirects` incluso). Passo a passo em `.claude/skills/publicar-demo`.

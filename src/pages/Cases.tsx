import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Dialog } from "../components/Dialog";
import { Icon } from "../components/Icon";
import { ImagePicker } from "../components/CaseMedia";
import { useStore } from "../store";
import { useCaseImage, useCases, type ClinicalCase } from "../cases";
import { initials, plural, timeAgo } from "../lib/format";

type Filter = "aguardando" | "andamento" | "concluidos" | "todos";

/** Situação do caso para a lista e o cabeçalho. */
export function caseStatus(c: ClinicalCase, lastFrom: "student" | "mentor", mentorView: boolean) {
  if (c.status === "concluido") return { key: "concluidos", label: "Concluído", pill: "pill-positive" } as const;
  if (lastFrom === "student") return { key: "aguardando", label: mentorView ? "Aguardando você" : "Aguardando o mentor", pill: "pill-warning" } as const;
  return { key: "andamento", label: "Mentor respondeu", pill: "pill-accent" } as const;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function Cases() {
  const { db, user } = useStore();
  const cs = useCases();
  const [params, setParams] = useSearchParams();
  const isMentor = user?.role === "mentor";
  const [filter, setFilter] = useState<Filter>(isMentor ? "aguardando" : "todos");
  const [q, setQ] = useState("");
  const composing = params.get("novo") === "1" && !isMentor;

  const rows = useMemo(
    () =>
      cs.cases.map((c) => ({
        c,
        st: caseStatus(c, cs.lastFrom(c), isMentor),
        student: db.users.find((u) => u.id === c.studentId),
        n: cs.messagesOf(c.id).length,
        unread: cs.unread(c.id),
        cover: cs.filesOf(c.id, null)[0]?.path,
      })),
    [cs, db.users, isMentor],
  );
  if (!user) return null;

  const base = rows.filter((r) => !q.trim() || norm(`${r.c.title} ${r.c.tooth ?? ""} ${r.c.description} ${r.student?.name ?? ""}`).includes(norm(q.trim())));
  const byFilter: Record<Filter, typeof rows> = {
    aguardando: base.filter((r) => r.st.key === "aguardando"),
    andamento: base.filter((r) => r.c.status === "aberto"),
    concluidos: base.filter((r) => r.c.status === "concluido"),
    todos: base,
  };
  const tabs: { id: Filter; label: string }[] = isMentor
    ? [
        { id: "aguardando", label: "Aguardando você" },
        { id: "andamento", label: "Em aberto" },
        { id: "concluidos", label: "Concluídos" },
        { id: "todos", label: "Todos" },
      ]
    : [
        { id: "todos", label: "Todos" },
        { id: "andamento", label: "Em aberto" },
        { id: "concluidos", label: "Concluídos" },
      ];
  const list = byFilter[filter];

  return (
    <div className="page">
      <header className="page-head page-head-row">
        <div>
          <h1 className="title">{isMentor ? "Casos dos alunos" : "Meus casos"}</h1>
          <p className="muted">
            {isMentor
              ? "Casos clínicos que os alunos enviaram para discutir com você. Cada caso é visto só pelo aluno e pela equipe."
              : "Apresente seus casos clínicos e discuta o planejamento com o mentor. Só você e a equipe da mentoria veem."}
          </p>
        </div>
        {!isMentor && !(cs.ready && cs.cases.length === 0) && (
          <button className="btn btn-primary" onClick={() => setParams({ novo: "1" })}>
            <Icon name="plus" size={18} /> Novo caso
          </button>
        )}
      </header>

      {cs.ready && cs.cases.length === 0 && !isMentor ? (
        <section className="card case-intro">
          <span className="icon-chip icon-chip-solid"><Icon name="case" size={24} /></span>
          <div>
            <h2 className="title-sm">Discuta seu primeiro caso com o mentor</h2>
            <ol className="case-steps">
              <li><strong>Conte o caso.</strong> Dente, queixa, testes, diagnóstico provável e o que você já fez.</li>
              <li><strong>Envie as imagens.</strong> Radiografias, tomografia e fotos clínicas, direto do celular.</li>
              <li><strong>Receba a orientação.</strong> O mentor responde no caso e vocês seguem a conversa até concluir.</li>
            </ol>
            <button className="btn btn-primary" onClick={() => setParams({ novo: "1" })}>
              <Icon name="plus" size={18} /> Enviar um caso
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="forum-tools">
            <div className="tabs" role="tablist" aria-label="Filtrar casos">
              {tabs.map((t) => (
                <button key={t.id} role="tab" aria-selected={filter === t.id} className="tab" onClick={() => setFilter(t.id)}>
                  {t.label} <span className="muted num">{byFilter[t.id].length}</span>
                </button>
              ))}
            </div>
            <div className="forum-search">
              <input
                className="search-input"
                type="search"
                placeholder={isMentor ? "Buscar por aluno, dente ou assunto…" : "Buscar nos meus casos…"}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Buscar casos"
              />
            </div>
          </div>

          {!cs.ready ? (
            <p className="empty">Carregando casos…</p>
          ) : list.length ? (
            <ul className="thread-list">
              {list.map(({ c, st, student, n, unread, cover }) => (
                <li key={c.id}>
                  <Link to={`/casos/${c.id}`} className={`thread-row case-row${unread ? " is-unread" : ""}`}>
                    <CaseThumb path={cover} tooth={c.tooth} />
                    <span className="thread-main">
                      <span className="thread-title-line">
                        <strong className="thread-title">{c.title}</strong>
                        <span className={`pill ${st.pill}`}>{st.label}</span>
                      </span>
                      <span className="thread-excerpt">{c.description}</span>
                      <span className="thread-meta">
                        {isMentor && (
                          <>
                            <span className="mini-avatar" aria-hidden="true">{student ? initials(student.name) : "?"}</span>
                            {student?.name ?? "Aluno removido"} ·{" "}
                          </>
                        )}
                        {c.updatedAt !== c.createdAt ? `atualizado ${timeAgo(c.updatedAt)}` : `enviado ${timeAgo(c.createdAt)}`}
                        {c.tooth && <span className="thread-tag">Dente {c.tooth}</span>}
                      </span>
                    </span>
                    <span className="thread-replies">
                      {unread > 0 ? (
                        <span className="nav-badge" aria-label={`${unread} novidades`}>{unread}</span>
                      ) : (
                        <Icon name="forum" size={18} />
                      )}
                      {n ? plural(n, "comentário", "comentários") : unread ? "novo" : "sem comentários"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">
              {q.trim()
                ? "Nenhum caso encontrado com essa busca."
                : filter === "aguardando"
                  ? "Nenhum caso esperando sua resposta. Tudo em dia!"
                  : filter === "concluidos"
                    ? "Nenhum caso concluído ainda."
                    : isMentor
                      ? "Os alunos ainda não enviaram casos."
                      : "Nenhum caso em aberto."}
            </p>
          )}
        </>
      )}

      {composing && <CaseComposer onClose={() => setParams({})} />}
    </div>
  );
}

function CaseThumb({ path, tooth }: { path?: string; tooth?: string }) {
  const url = useCaseImage(path);
  if (path && url) return <img className="case-thumb" src={url} alt="" loading="lazy" />;
  return (
    <span className="case-thumb case-thumb-empty" aria-hidden="true">
      {tooth && tooth.length <= 4 ? <strong>{tooth}</strong> : <Icon name="case" size={22} />}
    </span>
  );
}

function CaseComposer({ onClose }: { onClose: () => void }) {
  const cs = useCases();
  const nav = useNavigate();
  const [form, setForm] = useState({ title: "", tooth: "", description: "" });
  const [images, setImages] = useState<File[]>([]);
  const [anon, setAnon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (form.title.trim().length < 5) return setError("Dê um título ao caso (pelo menos 5 caracteres).");
    if (form.description.trim().length < 30) return setError("Descreva o caso com um pouco mais de detalhe.");
    if (!anon) return setError("Confirme que o caso não identifica o paciente.");
    setBusy(true);
    const r = await cs.createCase(form, images);
    setBusy(false);
    if (!r.ok || !r.id) return setError(r.message ?? "Não foi possível enviar o caso.");
    nav(`/casos/${r.id}`, { replace: true, state: r.message ? { notice: r.message } : undefined });
  };

  return (
    <Dialog title="Novo caso" onClose={() => !busy && onClose()}>
      <form className="form-stack" onSubmit={submit} noValidate>
        <div className="field-row case-field-row">
          <label className="field">
            <span>Título</span>
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Ex.: Retratamento em 36 com instrumento fraturado"
              autoFocus
              maxLength={120}
            />
          </label>
          <label className="field">
            <span>Dente (opcional)</span>
            <input value={form.tooth} onChange={(e) => setForm({ ...form, tooth: e.target.value })} placeholder="Ex.: 36" maxLength={40} />
          </label>
        </div>
        <label className="field">
          <span>O caso</span>
          <textarea
            rows={7}
            maxLength={6000}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder={"Idade e sexo do paciente, queixa principal e histórico.\nTestes: frio, percussão, palpação, sondagem.\nDiagnóstico provável, o que você já fez e qual é a sua dúvida."}
          />
        </label>
        <div className="field">
          <span>Radiografias e fotos</span>
          <ImagePicker files={images} onChange={setImages} />
        </div>
        <label className="check-row">
          <input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} />
          <span>Removi nome, rosto, documentos e qualquer dado que identifique o paciente, no texto e nas imagens.</span>
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="row-gap end">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? (images.length ? "Enviando imagens…" : "Enviando…") : "Enviar caso"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

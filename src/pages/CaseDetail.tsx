import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Gallery, ImagePicker } from "../components/CaseMedia";
import { PushNudge } from "../components/Notifications";
import { useStore } from "../store";
import { useCases } from "../cases";
import { initials, plural, timeAgo } from "../lib/format";
import { Linkified } from "./Messages";
import { caseStatus } from "./Cases";

export function CaseDetail() {
  const { caseId } = useParams();
  const { db, user } = useStore();
  const cs = useCases();
  const nav = useNavigate();
  const loc = useLocation();
  const [text, setText] = useState("");
  const [images, setImages] = useState<File[]>([]);
  const [busy, setBusy] = useState<"send" | "status" | "delete" | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(
    (loc.state as { notice?: string } | null)?.notice ? { ok: false, text: (loc.state as { notice: string }).notice } : null,
  );
  const input = useRef<HTMLTextAreaElement>(null);
  const c = cs.cases.find((x) => x.id === caseId);
  const messages = c ? cs.messagesOf(c.id) : [];
  const unread = c ? cs.unread(c.id) : 0;

  // leu o que está na tela (só com o app visível)
  useEffect(() => {
    if (!c) return;
    const mark = () => document.visibilityState === "visible" && cs.markRead(c.id);
    if (unread > 0) mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [unread, c, cs]);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 96), 320)}px`;
  }, [text]);

  if (!user) return null;
  const isMentor = user.role === "mentor";
  const backTo = (
    <Link to="/casos" className="back">
      <Icon name="back" /> {isMentor ? "Casos dos alunos" : "Meus casos"}
    </Link>
  );
  if (!c)
    return (
      <div className="page">
        {backTo}
        <h1 className="title">{cs.ready ? "Caso não encontrado" : "Carregando caso…"}</h1>
        {cs.ready && <p className="muted">Ele pode ter sido excluído.</p>}
      </div>
    );

  const student = db.users.find((u) => u.id === c.studentId);
  const mentorIds = new Set(db.users.filter((u) => u.role === "mentor").map((u) => u.id));
  const st = caseStatus(c, cs.lastFrom(c), isMentor);
  const closed = c.status === "concluido";
  const person = (id: string) => db.users.find((u) => u.id === id);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !images.length) return;
    setBusy("send");
    setNotice(null);
    const r = await cs.sendMessage(c.id, text, images);
    setBusy(null);
    if (!r.ok) return setNotice({ ok: false, text: r.message ?? "Não foi possível enviar." });
    setText("");
    setImages([]);
    if (r.message) setNotice({ ok: false, text: r.message });
  };

  const toggleStatus = async () => {
    setBusy("status");
    const r = await cs.setStatus(c.id, closed ? "aberto" : "concluido");
    setBusy(null);
    if (!r.ok) setNotice({ ok: false, text: r.message ?? "Não foi possível mudar a situação." });
  };

  const remove = async () => {
    if (!confirm("Excluir este caso, com as imagens e toda a discussão? Isso não pode ser desfeito.")) return;
    setBusy("delete");
    const r = await cs.deleteCase(c.id);
    setBusy(null);
    if (!r.ok) return setNotice({ ok: false, text: r.message ?? "Não foi possível excluir." });
    nav("/casos", { replace: true });
  };

  return (
    <div className="page page-thread page-case">
      {backTo}

      <article className="card thread-card">
        <div className="thread-head">
          <span className={`pill ${st.pill}`}>{st.label}</span>
          {c.tooth && <span className="thread-tag">Dente {c.tooth}</span>}
        </div>
        <h1 className="thread-h1">{c.title}</h1>
        <p className="thread-body"><Linkified text={c.description} /></p>
        <Gallery files={cs.filesOf(c.id, null)} label="Imagens do caso" />
        <div className="thread-foot">
          <span className="thread-meta">
            <span className="mini-avatar" aria-hidden="true">{student ? initials(student.name) : "?"}</span>
            {student?.name ?? "Aluno removido"} · enviado {timeAgo(c.createdAt)}
            {closed && c.closedAt && <> · concluído {timeAgo(c.closedAt)}</>}
          </span>
          <div className="row-gap">
            <button className={`btn btn-sm ${closed ? "btn-ghost" : "btn-secondary"}`} onClick={toggleStatus} disabled={!!busy}>
              <Icon name={closed ? "reply" : "solved"} size={16} /> {closed ? "Reabrir caso" : "Marcar como concluído"}
            </button>
            <button className="icon-btn danger" aria-label="Excluir caso" onClick={remove} disabled={!!busy}>
              <Icon name="trash" />
            </button>
          </div>
        </div>
      </article>

      <section className="block">
        <h2 className="panel-title">{messages.length ? `Discussão · ${plural(messages.length, "comentário", "comentários")}` : "Discussão"}</h2>
        {messages.length > 0 ? (
          <ul className="reply-list">
            {messages.map((m) => {
              const who = person(m.senderId);
              const fromMentor = mentorIds.has(m.senderId);
              return (
                <li key={m.id} className={`reply${fromMentor ? " is-mentor" : ""}`}>
                  <div className="reply-head">
                    <span className={`mini-avatar${fromMentor ? " is-mentor" : ""}`} aria-hidden="true">{who ? initials(who.name) : "?"}</span>
                    <strong>{m.senderId === user.id ? "Você" : (who?.name ?? "Usuário removido")}</strong>
                    {fromMentor && <span className="pill pill-accent">Mentor</span>}
                    <span className="muted">· <time dateTime={m.createdAt}>{timeAgo(m.createdAt)}</time></span>
                  </div>
                  <p className="reply-body"><Linkified text={m.body} /></p>
                  <Gallery files={cs.filesOf(c.id, m.id)} label="Imagens do comentário" />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="empty">
            {isMentor
              ? `${student ? student.name.split(" ")[0] : "O aluno"} está aguardando sua orientação. Responda abaixo; o aluno é avisado na hora.`
              : "O mentor já foi avisado do seu caso. A resposta aparece aqui e você recebe uma notificação."}
          </p>
        )}
      </section>

      {closed ? (
        <div className="card case-closed">
          <Icon name="solved" size={20} />
          <span>Caso concluído. Para continuar a discussão, reabra o caso.</span>
          <button className="btn btn-ghost btn-sm" onClick={toggleStatus} disabled={!!busy}>Reabrir caso</button>
        </div>
      ) : (
        <form className="card reply-form case-reply" onSubmit={submit}>
          <label className="panel-title" htmlFor="case-reply">
            {isMentor ? "Orientação do mentor" : "Seu comentário"}
          </label>
          <PushNudge text={isMentor ? "Ative as notificações para saber na hora quando um aluno enviar um caso." : "Ative as notificações para saber na hora quando o mentor responder."} />
          <textarea
            id="case-reply"
            ref={input}
            rows={4}
            maxLength={4000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={isMentor ? "Escreva a orientação: diagnóstico, planejamento, próximos passos…" : "Conte como foi, mande a radiografia de controle ou tire uma dúvida…"}
          />
          <div className="case-reply-foot">
            <ImagePicker files={images} onChange={setImages} compact />
            <button className="btn btn-primary" type="submit" disabled={(!text.trim() && !images.length) || !!busy}>
              <Icon name="send" size={16} /> {busy === "send" ? (images.length ? "Enviando imagens…" : "Enviando…") : "Enviar"}
            </button>
          </div>
        </form>
      )}
      {notice && (
        <p className={notice.ok ? "caption" : "form-error"} role="status">
          {notice.text}
        </p>
      )}
    </div>
  );
}

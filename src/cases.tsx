import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import { useStore } from "./store";

// Meus casos: o aluno apresenta um caso clínico e discute com o mentor.
// * Cada caso é privado: o banco só entrega ao aluno dono e aos mentores.
// * Novidades chegam em tempo real (Postgres Changes, com as mesmas regras do banco).
// * Imagens ficam no bucket privado "casos" e são mostradas por links assinados (expiram em 1 h).
//   Antes de enviar, o app recomprime para JPEG: fica leve e sai sem os metadados (EXIF, GPS).

export type CaseStatus = "aberto" | "concluido";

export interface ClinicalCase {
  id: string;
  studentId: string;
  title: string;
  tooth?: string;
  description: string;
  status: CaseStatus;
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
}

export interface CaseMessage {
  id: string;
  caseId: string;
  studentId: string;
  senderId: string;
  body: string;
  createdAt: string;
}

export interface CaseFile {
  id: string;
  caseId: string;
  messageId: string | null;
  uploadedBy: string;
  path: string;
  width?: number;
  height?: number;
  createdAt: string;
}

type Result = { ok: boolean; message?: string; id?: string };

interface Cases {
  ready: boolean;
  cases: ClinicalCase[]; // mais recentes (atividade) primeiro
  messagesOf: (caseId: string) => CaseMessage[];
  filesOf: (caseId: string, messageId: string | null) => CaseFile[];
  /** Quem falou por último no caso: "student" (aguardando o mentor) ou "mentor". */
  lastFrom: (c: ClinicalCase) => "student" | "mentor";
  unread: (caseId: string) => number;
  /** Mentor: caso que ele ainda não abriu. */
  isNew: (caseId: string) => boolean;
  totalUnread: number;
  createCase: (c: { title: string; tooth?: string; description: string }, images: File[]) => Promise<Result>;
  sendMessage: (caseId: string, body: string, images: File[]) => Promise<Result>;
  setStatus: (caseId: string, status: CaseStatus) => Promise<Result>;
  deleteCase: (caseId: string) => Promise<Result>;
  markRead: (caseId: string) => void;
}

export const MAX_IMAGES = 6;
const MAX_INPUT_BYTES = 30 * 1024 * 1024;
const MAX_SIDE = 2200;

const Ctx = createContext<Cases | null>(null);

type CaseRow = {
  id: string; student_id: string; title: string; tooth: string | null; description: string; status: CaseStatus;
  created_at: string; updated_at: string; closed_at: string | null;
};
type MsgRow = { id: string; case_id: string; student_id: string; sender_id: string; body: string; created_at: string };
type FileRow = { id: string; case_id: string; message_id: string | null; uploaded_by: string; path: string; width: number | null; height: number | null; created_at: string };
type ReadRow = { case_id: string; last_read_at: string };

const toCase = (r: CaseRow): ClinicalCase => ({
  id: r.id, studentId: r.student_id, title: r.title, tooth: r.tooth ?? undefined, description: r.description, status: r.status,
  createdAt: r.created_at, updatedAt: r.updated_at, closedAt: r.closed_at ?? undefined,
});
const toMsg = (r: MsgRow): CaseMessage => ({ id: r.id, caseId: r.case_id, studentId: r.student_id, senderId: r.sender_id, body: r.body, createdAt: r.created_at });
const toFile = (r: FileRow): CaseFile => ({
  id: r.id, caseId: r.case_id, messageId: r.message_id, uploadedBy: r.uploaded_by, path: r.path,
  width: r.width ?? undefined, height: r.height ?? undefined, createdAt: r.created_at,
});

const upsert = <T extends { id: string }>(list: T[], item: T) => {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) return [...list, item];
  const copy = list.slice();
  copy[i] = item;
  return copy;
};

function friendly(msg: string): string {
  if (/network|fetch/i.test(msg)) return "Sem conexão com o servidor. Verifique sua internet e tente de novo.";
  if (/row-level security|permission|not allowed|unauthorized/i.test(msg)) return "Você não tem permissão para isso.";
  if (/check constraint|violates/i.test(msg)) return "Confira os campos: algum texto está curto ou longo demais.";
  if (/exceeded|too large|payload/i.test(msg)) return "Imagem grande demais. Tente uma foto menor.";
  return "Não foi possível concluir. Tente de novo em instantes.";
}

/** Recomprime a imagem para JPEG (no máximo 2200 px no maior lado), sem metadados. */
export async function prepareImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new Error("Envie só imagens (JPG, PNG ou foto do celular).");
  if (file.size > MAX_INPUT_BYTES) throw new Error("Imagem grande demais (máximo 30 MB).");
  let source: CanvasImageSource;
  let w: number, h: number;
  try {
    const bmp = await createImageBitmap(file);
    source = bmp;
    w = bmp.width;
    h = bmp.height;
  } catch {
    // navegadores sem createImageBitmap para o formato: tenta pelo <img>
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      source = img;
      w = img.naturalWidth;
      h = img.naturalHeight;
    } catch {
      throw new Error("Não foi possível abrir esta imagem. Tente exportar como JPG.");
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // PNG transparente vira fundo branco
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(source, 0, 0, cw, ch);
  if ("close" in source && typeof source.close === "function") source.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.86));
  if (!blob) throw new Error("Não foi possível preparar a imagem.");
  return { blob, width: cw, height: ch };
}

// ---------------------------------------------------------------- links assinados (com cache e em lote)
const urlCache = new Map<string, { url: string; exp: number }>();
const waiting = new Map<string, ((u: string | null) => void)[]>();
let flushTimer: number | null = null;

function flush() {
  flushTimer = null;
  const paths = [...waiting.keys()];
  const cbs = new Map(waiting);
  waiting.clear();
  void supabase.storage
    .from("casos")
    .createSignedUrls(paths, 3600)
    .then(({ data }) => {
      const got = new Map((data ?? []).map((d) => [d.path ?? "", d.signedUrl]));
      for (const p of paths) {
        const u = got.get(p) ?? null;
        if (u) urlCache.set(p, { url: u, exp: Date.now() + 50 * 60000 });
        for (const cb of cbs.get(p) ?? []) cb(u);
      }
    });
}

function signedUrl(path: string): Promise<string | null> {
  const hit = urlCache.get(path);
  if (hit && hit.exp > Date.now()) return Promise.resolve(hit.url);
  return new Promise((res) => {
    waiting.set(path, [...(waiting.get(path) ?? []), res]);
    flushTimer ??= window.setTimeout(flush, 30);
  });
}

/** Link assinado de uma imagem do caso (null enquanto carrega ou se falhar). */
export function useCaseImage(path: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => {
    const hit = path ? urlCache.get(path) : undefined;
    return hit && hit.exp > Date.now() ? hit.url : null;
  });
  useEffect(() => {
    if (!path) return;
    let alive = true;
    void signedUrl(path).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [path]);
  return url;
}

// ---------------------------------------------------------------- provedor
export function CasesProvider({ children }: { children: ReactNode }) {
  const { user } = useStore();
  const me = user?.id ?? null;
  const isMentor = user?.role === "mentor";
  const [cases, setCases] = useState<ClinicalCase[]>([]);
  const [messages, setMessages] = useState<CaseMessage[]>([]);
  const [files, setFiles] = useState<CaseFile[]>([]);
  const [reads, setReads] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);

  const fetchAll = useCallback(async () => {
    const [c, m, f, r] = await Promise.all([
      supabase.from("cases").select("*"),
      supabase.from("case_messages").select("*").order("created_at"),
      supabase.from("case_files").select("*").order("created_at"),
      supabase.from("case_reads").select("case_id, last_read_at"),
    ]);
    if (c.error || m.error || f.error || r.error) return;
    setCases((c.data as CaseRow[]).map(toCase));
    setMessages((m.data as MsgRow[]).map(toMsg));
    setFiles((f.data as FileRow[]).map(toFile));
    setReads(Object.fromEntries((r.data as ReadRow[]).map((x) => [x.case_id, x.last_read_at])));
    setReady(true);
  }, []);

  useEffect(() => {
    if (!me) return;
    setReady(false);
    setCases([]);
    setMessages([]);
    setFiles([]);
    setReads({});
    let channel: RealtimeChannel | null = null;
    let cancelled = false;
    const filter = isMentor ? {} : { filter: `student_id=eq.${me}` };
    void (async () => {
      await supabase.realtime.setAuth();
      if (cancelled) return;
      channel = supabase
        .channel(`casos:${me}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "cases", ...filter }, (p) => setCases((l) => upsert(l, toCase(p.new as CaseRow))))
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cases", ...filter }, (p) => setCases((l) => upsert(l, toCase(p.new as CaseRow))))
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "cases" }, (p) => {
          const id = (p.old as { id?: string }).id;
          if (!id) return;
          setCases((l) => l.filter((c) => c.id !== id));
          setMessages((l) => l.filter((m) => m.caseId !== id));
          setFiles((l) => l.filter((f) => f.caseId !== id));
        })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "case_messages", ...filter }, (p) =>
          setMessages((l) => upsert(l, toMsg(p.new as MsgRow))),
        )
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "case_files", ...filter }, (p) =>
          setFiles((l) => upsert(l, toFile(p.new as FileRow))),
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") void fetchAll();
        });
    })();
    const onVisible = () => document.visibilityState === "visible" && void fetchAll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [me, isMentor, fetchAll]);

  const sortedCases = useMemo(() => [...cases].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [cases]);
  const sortedMessages = useMemo(() => [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [messages]);

  const messagesOf = useCallback((caseId: string) => sortedMessages.filter((m) => m.caseId === caseId), [sortedMessages]);
  const filesOf = useCallback((caseId: string, messageId: string | null) => files.filter((f) => f.caseId === caseId && f.messageId === messageId), [files]);

  const lastFrom = useCallback(
    (c: ClinicalCase) => {
      const last = sortedMessages.filter((m) => m.caseId === c.id).at(-1);
      return !last || last.senderId === c.studentId ? "student" : "mentor";
    },
    [sortedMessages],
  );

  const unread = useCallback(
    (caseId: string) => {
      if (!me) return 0;
      const c = cases.find((x) => x.id === caseId);
      if (!c) return 0;
      const since = reads[caseId];
      const n = messages.filter((m) => m.caseId === caseId && m.senderId !== me && (!since || m.createdAt > since)).length;
      // para o mentor, caso que ele nunca abriu também é novidade
      return n + (isMentor && !since && c.studentId !== me ? 1 : 0);
    },
    [me, isMentor, cases, messages, reads],
  );

  const isNew = useCallback(
    (caseId: string) => {
      const c = cases.find((x) => x.id === caseId);
      return !!c && isMentor && !reads[caseId] && c.studentId !== me;
    },
    [cases, isMentor, reads, me],
  );

  const totalUnread = useMemo(() => cases.reduce((n, c) => n + unread(c.id), 0), [cases, unread]);

  const markRead = useCallback(
    (caseId: string) => {
      if (!me || unread(caseId) === 0) return;
      setReads((r) => ({ ...r, [caseId]: new Date().toISOString() }));
      void supabase
        .from("case_reads")
        .upsert({ user_id: me, case_id: caseId }, { onConflict: "user_id,case_id" })
        .select("case_id, last_read_at")
        .single()
        .then(({ data }) => data && setReads((r) => ({ ...r, [caseId]: (data as ReadRow).last_read_at })));
    },
    [me, unread],
  );

  /** Envia as imagens para a pasta do caso; devolve os caminhos que deram certo. */
  const uploadAll = useCallback(async (c: { id: string; studentId: string }, images: File[]) => {
    const done: { path: string; width: number; height: number }[] = [];
    let failed = 0;
    let reason = "";
    for (const file of images.slice(0, MAX_IMAGES)) {
      try {
        const img = await prepareImage(file);
        const path = `${c.studentId}/${c.id}/${crypto.randomUUID()}.jpg`;
        const { error } = await supabase.storage.from("casos").upload(path, img.blob, { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
        if (error) throw error;
        done.push({ path, width: img.width, height: img.height });
      } catch (e) {
        failed++;
        reason = e instanceof Error && /Envie|grande|abrir/.test(e.message) ? e.message : "";
      }
    }
    return { done, failed, reason };
  }, []);

  const createCase = useCallback(
    async (input: { title: string; tooth?: string; description: string }, images: File[]): Promise<Result> => {
      if (!me) return { ok: false, message: "Entre na plataforma de novo." };
      const { data, error } = await supabase
        .from("cases")
        .insert({ title: input.title.trim(), tooth: input.tooth?.trim() || null, description: input.description.trim() })
        .select("*")
        .single();
      if (error || !data) return { ok: false, message: friendly(error?.message ?? "") };
      const c = toCase(data as CaseRow);
      setCases((l) => upsert(l, c));
      setReads((r) => ({ ...r, [c.id]: c.createdAt }));
      if (!images.length) return { ok: true, id: c.id };
      const up = await uploadAll(c, images);
      if (up.done.length) {
        const { data: rows } = await supabase
          .from("case_files")
          .insert(up.done.map((d) => ({ case_id: c.id, path: d.path, width: d.width, height: d.height })))
          .select("*");
        if (rows) setFiles((l) => (rows as FileRow[]).reduce((acc, r) => upsert(acc, toFile(r)), l));
      }
      return up.failed
        ? { ok: true, id: c.id, message: up.reason || `O caso foi publicado, mas ${up.failed === 1 ? "1 imagem não foi enviada" : `${up.failed} imagens não foram enviadas`}.` }
        : { ok: true, id: c.id };
    },
    [me, uploadAll],
  );

  const sendMessage = useCallback(
    async (caseId: string, body: string, images: File[]): Promise<Result> => {
      const c = cases.find((x) => x.id === caseId);
      if (!me || !c) return { ok: false, message: "Caso não encontrado." };
      // as imagens sobem primeiro: a mensagem só aparece quando estiver completa
      const up = images.length ? await uploadAll(c, images) : { done: [], failed: 0, reason: "" };
      if (images.length && !up.done.length && !body.trim()) return { ok: false, message: up.reason || "Não foi possível enviar as imagens." };
      const text = body.trim() || (up.done.length === 1 ? "Enviou uma imagem." : `Enviou ${up.done.length} imagens.`);
      const { data, error } = await supabase.from("case_messages").insert({ case_id: caseId, body: text.slice(0, 4000) }).select("*").single();
      if (error || !data) {
        if (up.done.length) void supabase.storage.from("casos").remove(up.done.map((d) => d.path));
        return { ok: false, message: friendly(error?.message ?? "") };
      }
      const msg = toMsg(data as MsgRow);
      setMessages((l) => upsert(l, msg));
      setReads((r) => ({ ...r, [caseId]: msg.createdAt }));
      if (up.done.length) {
        const { data: rows } = await supabase
          .from("case_files")
          .insert(up.done.map((d) => ({ case_id: caseId, message_id: msg.id, path: d.path, width: d.width, height: d.height })))
          .select("*");
        if (rows) setFiles((l) => (rows as FileRow[]).reduce((acc, r) => upsert(acc, toFile(r)), l));
      }
      return up.failed
        ? { ok: true, message: up.reason || `${up.failed === 1 ? "1 imagem não foi enviada" : `${up.failed} imagens não foram enviadas`}. Tente de novo.` }
        : { ok: true };
    },
    [me, cases, uploadAll],
  );

  const setStatus = useCallback(async (caseId: string, status: CaseStatus): Promise<Result> => {
    const { data, error } = await supabase.from("cases").update({ status }).eq("id", caseId).select("*").single();
    if (error || !data) return { ok: false, message: friendly(error?.message ?? "") };
    setCases((l) => upsert(l, toCase(data as CaseRow)));
    return { ok: true };
  }, []);

  const deleteCase = useCallback(
    async (caseId: string): Promise<Result> => {
      const c = cases.find((x) => x.id === caseId);
      if (!c) return { ok: false, message: "Caso não encontrado." };
      // apaga as imagens da pasta do caso antes do registro (depois as regras não deixariam)
      const folder = `${c.studentId}/${c.id}`;
      const { data: listed } = await supabase.storage.from("casos").list(folder, { limit: 1000 });
      const paths = [...new Set([...(listed ?? []).map((o) => `${folder}/${o.name}`), ...files.filter((f) => f.caseId === caseId).map((f) => f.path)])];
      if (paths.length) {
        const { error } = await supabase.storage.from("casos").remove(paths);
        if (error) return { ok: false, message: friendly(error.message) };
      }
      const { error } = await supabase.from("cases").delete().eq("id", caseId);
      if (error) return { ok: false, message: friendly(error.message) };
      setCases((l) => l.filter((x) => x.id !== caseId));
      setMessages((l) => l.filter((m) => m.caseId !== caseId));
      setFiles((l) => l.filter((f) => f.caseId !== caseId));
      return { ok: true };
    },
    [cases, files],
  );

  const value: Cases = {
    ready,
    cases: sortedCases,
    messagesOf,
    filesOf,
    lastFrom,
    unread,
    isNew,
    totalUnread,
    createCase,
    sendMessage,
    setStatus,
    deleteCase,
    markRead,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCases(): Cases {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCases fora do CasesProvider");
  return c;
}

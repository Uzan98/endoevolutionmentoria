import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";
import { MAX_IMAGES, useCaseImage, type CaseFile } from "../cases";

/** Escolha de imagens com miniaturas (radiografias, fotos clínicas). */
export function ImagePicker({ files, onChange, compact }: { files: File[]; onChange: (f: File[]) => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => files.map((f) => ({ f, url: URL.createObjectURL(f) })), [files]);
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews]);
  const left = MAX_IMAGES - files.length;

  return (
    <div className={`img-picker${compact ? " is-compact" : ""}`}>
      {previews.length > 0 && (
        <ul className="img-previews">
          {previews.map(({ f, url }, i) => (
            <li key={url}>
              <img src={url} alt={`Imagem ${i + 1}: ${f.name}`} />
              <button type="button" className="img-remove" aria-label={`Remover ${f.name}`} onClick={() => onChange(files.filter((x) => x !== f))}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {left > 0 && (
        <button type="button" className={compact ? "chip-btn" : "img-add"} onClick={() => input.current?.click()}>
          <Icon name="image" size={compact ? 14 : 20} />
          {compact ? "Imagem" : files.length ? `Adicionar mais (até ${MAX_IMAGES})` : "Adicionar radiografias e fotos"}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
          onChange([...files, ...picked].slice(0, MAX_IMAGES));
          e.target.value = "";
        }}
      />
    </div>
  );
}

function Thumb({ file, index, onOpen }: { file: CaseFile; index: number; onOpen: () => void }) {
  const url = useCaseImage(file.path);
  return (
    <button type="button" className="gallery-item" onClick={onOpen} aria-label={`Ampliar imagem ${index + 1}`} disabled={!url}>
      {url ? <img src={url} alt="" loading="lazy" /> : <span className="gallery-wait" aria-hidden="true" />}
    </button>
  );
}

/** Grade de imagens do caso; toque amplia. */
export function Gallery({ files, label }: { files: CaseFile[]; label: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!files.length) return null;
  return (
    <>
      <div className={`gallery${files.length === 1 ? " is-single" : ""}`} role="list" aria-label={label}>
        {files.map((f, i) => (
          <div role="listitem" key={f.id}>
            <Thumb file={f} index={i} onOpen={() => setOpen(i)} />
          </div>
        ))}
      </div>
      {open !== null && <Lightbox files={files} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
}

function Lightbox({ files, index, onIndex, onClose }: { files: CaseFile[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const url = useCaseImage(files[index]?.path);
  const many = files.length > 1;
  const go = (d: number) => onIndex((index + d + files.length) % files.length);
  useEffect(() => {
    if (!many) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  return (
    <Dialog title={many ? `Imagem ${index + 1} de ${files.length}` : "Imagem do caso"} onClose={onClose} wide>
      <div className="lightbox">
        {url ? <img src={url} alt={`Imagem ${index + 1} do caso`} /> : <span className="gallery-wait" />}
        {many && (
          <>
            <button type="button" className="round-btn lightbox-nav prev" aria-label="Imagem anterior" onClick={() => go(-1)}>
              <Icon name="back" size={20} />
            </button>
            <button type="button" className="round-btn lightbox-nav next" aria-label="Próxima imagem" onClick={() => go(1)}>
              <Icon name="chevron" size={20} />
            </button>
          </>
        )}
      </div>
      {url && (
        <p className="lightbox-foot">
          <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
            Abrir em tamanho original
          </a>
        </p>
      )}
    </Dialog>
  );
}

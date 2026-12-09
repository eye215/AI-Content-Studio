"use client";
import { useEffect, useState } from "react";
import { errorLabel } from "./labels";

type Ref = { id: string; filename: string; createdAt: string };

export default function References({ brandId }: { brandId: string }) {
  const [refs, setRefs] = useState<Ref[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/brands/${brandId}/references`)
      .then((r) => r.json())
      .then((d) => setRefs(d.references ?? []))
      .catch(() => setRefs([]));
  }, [brandId]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      for (const file of Array.from(files)) {
        const body = new FormData();
        body.append("file", file);
        const res = await fetch(`/api/brands/${brandId}/references`, {
          method: "POST",
          body,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error?.code ?? "FAILED");
        setRefs(data.references);
      }
    } catch (e) {
      setError(errorLabel((e as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel refs">
      <div className="section-top">
        <h2>캐릭터 보드</h2>
        <span className="muted">{refs ? `${refs.length}장` : ""}</span>
      </div>
      <p className="muted">
        캐릭터 기준 이미지(보드·정면·전신 등)를 올려 두세요. 비공개
        저장소(R2)에만 보관되며, 장면 이미지는 가장 최근에 올린 보드를 보고 같은
        캐릭터로 그립니다(FLUX.2 klein, Cloudflare 무료 한도 내).
      </p>
      {refs && refs.length > 0 && (
        <div className="refs-grid">
          {refs.map((r) => (
            <a
              key={r.id}
              href={`/api/media/${r.id}`}
              target="_blank"
              rel="noreferrer"
            >
              {/* biome-ignore lint/performance/noImgElement: private authenticated media stream */}
              <img
                src={`/api/media/${r.id}`}
                alt={r.filename || "캐릭터 보드"}
              />
            </a>
          ))}
        </div>
      )}
      <label className={`refs-upload ${busy ? "is-busy" : ""}`}>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={busy}
          onChange={(e) => {
            upload(e.target.files);
            e.target.value = "";
          }}
        />
        {busy ? "올리는 중…" : "+ 이미지 올리기"}
      </label>
      {error && <p className="form-error">{error}</p>}
    </section>
  );
}

"use client";
import { type FormEvent, useState } from "react";

export default function LoginForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = event.currentTarget;
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: new FormData(form).get("password") }),
      });
      if (response.ok) {
        form.reset();
        window.location.assign("/studio");
        return;
      }
      setError(
        response.status === 429
          ? "로그인 시도가 많습니다. 15분 후 다시 시도하세요."
          : response.status === 401
            ? "관리자 비밀번호를 확인하세요."
            : "로그인을 처리하지 못했습니다. 로컬 설정과 서버 상태를 확인하세요.",
      );
    } catch {
      setError("서버에 연결하지 못했습니다. 다시 시도하세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="studio-form">
      <label htmlFor="password">관리자 비밀번호</label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        maxLength={256}
        disabled={busy}
      />
      <button type="submit" disabled={busy}>
        {busy ? "확인 중…" : "관리자 로그인"}
      </button>
      <p role="alert" className="form-error">
        {error}
      </p>
    </form>
  );
}

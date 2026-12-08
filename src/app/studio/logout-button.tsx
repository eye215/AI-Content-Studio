"use client";
import { useState } from "react";
export default function LogoutButton() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (response.ok || response.status === 401)
        window.location.assign("/login");
      else setError("로그아웃하지 못했습니다. 다시 시도하세요.");
    } catch {
      setError("서버에 연결하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        onClick={logout}
        disabled={busy}
        className="secondary-button"
      >
        {busy ? "처리 중…" : "로그아웃"}
      </button>
      <span role="alert">{error}</span>
    </div>
  );
}

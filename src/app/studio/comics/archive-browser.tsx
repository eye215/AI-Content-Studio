"use client";

import { useState } from "react";

type Story = {
  story_no: number;
  category: string;
  title: string;
  details: string;
};
type Candidate = {
  candidate_no: number;
  category: string;
  title: string;
  concept: string;
  story_no: number | null;
};
type Cut = { visual: string; dialogue: string; seconds: number };

export default function ArchiveBrowser({
  stories,
  candidates,
}: {
  stories: Story[];
  candidates: Candidate[];
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [title, setTitle] = useState("");
  const [cuts, setCuts] = useState<Cut[]>([]);
  const categories = [...new Set(candidates.map((c) => c.category))].sort();
  const filtered = candidates.filter(
    (c) =>
      (!category || c.category === category) &&
      (c.title + " " + c.concept).toLowerCase().includes(query.toLowerCase()),
  );
  const source = stories.find((s) => s.story_no === selected?.story_no);
  function choose(candidate: Candidate) {
    if (selected && !window.confirm("현재 편집 중인 초안을 바꾸시겠습니까?")) return;
    setSelected(candidate);
    setTitle(candidate.title);
    setCuts([{ visual: "", dialogue: "", seconds: 3 }]);
  }
  function changeCut(index: number, change: Partial<Cut>) {
    setCuts((current) =>
      current.map((cut, i) => (i === index ? { ...cut, ...change } : cut)),
    );
  }
  function download() {
    if (!selected) return;
    const draft = {
      version: 1,
      candidateNo: selected.candidate_no,
      title,
      cuts,
      publishing: "manual",
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "comic-draft-" + selected.candidate_no + ".json";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section>
      <h2>회차 후보 {candidates.length}개</h2>
      <label>
        소재 검색
        <input value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <label>
        카테고리
        <select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">전체</option>
          {categories.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <p>검색 결과 {filtered.length}개</p>
      {filtered.map((candidate) => (
        <details key={candidate.candidate_no}>
          <summary>{candidate.candidate_no}. [{candidate.category}] {candidate.title}</summary>
          <p>{candidate.concept}</p>
          <button type="button" onClick={() => choose(candidate)}>콘티 초안 편집</button>
        </details>
      ))}
      {selected && (
        <section>
          <h2>콘티 초안</h2>
          <p>브라우저 임시 편집 · DB 저장 및 AI 생성 미연동 · 회차 순서 변경 없음</p>
          <label>제목<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <p>{selected.concept}</p>
          {source ? <details><summary>연결된 경험담</summary><p>{source.details}</p></details> : <p>원본 경험담 확인 필요</p>}
          {cuts.map((cut, index) => (
            <fieldset key={index}>
              <legend>컷 {index + 1}</legend>
              <label>장면 설명<textarea value={cut.visual} onChange={(event) => changeCut(index, { visual: event.target.value })} /></label>
              <label>대사 및 자막<textarea value={cut.dialogue} onChange={(event) => changeCut(index, { dialogue: event.target.value })} /></label>
              <label>초<input type="number" min={1} max={15} value={cut.seconds} onChange={(event) => changeCut(index, { seconds: Math.min(15, Math.max(1, Number(event.target.value) || 1)) })} /></label>
              <button type="button" disabled={cuts.length === 1} onClick={() => setCuts((current) => current.filter((_, i) => i !== index))}>삭제</button>
            </fieldset>
          ))}
          <button type="button" disabled={cuts.length >= 30} onClick={() => setCuts((current) => [...current, { visual: "", dialogue: "", seconds: 3 }])}>컷 추가</button>
          <p>총 {cuts.reduce((sum, cut) => sum + cut.seconds, 0)}초</p>
          <button type="button" onClick={download}>콘티 JSON 다운로드</button>
        </section>
      )}
    </section>
  );
}

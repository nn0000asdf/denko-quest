"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { categoryOrder, questions, type Category, type Question } from "./questions";

type View = "home" | "exam" | "result" | "review" | "analysis" | "book" | "settings";
type Mode = "diagnostic" | "daily" | "cbt";
type Confidence = "確信" | "迷った" | "勘";

type Attempt = {
  date: string;
  mode: Mode;
  questionIds: number[];
  answers: Record<number, number>;
  confidence: Record<number, Confidence>;
  times: Record<number, number>;
  score: number;
};

type Profile = {
  xp: number;
  coins: number;
  restoration: number;
  streak: number;
  mute: boolean;
  attempts: Attempt[];
};

const initialProfile: Profile = {
  xp: 0,
  coins: 0,
  restoration: 8,
  streak: 0,
  mute: true,
  attempts: [],
};

const storageKey = "denko-quest-profile-v1";

function scoreOf(qs: Question[], answers: Record<number, number>) {
  return qs.reduce((sum, q) => sum + (answers[q.id] === q.answer ? 1 : 0), 0);
}

function formatTime(seconds: number) {
  const s = Math.max(0, seconds);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function levelFromXp(xp: number) {
  return Math.floor(xp / 400) + 1;
}

function categoryStats(qs: Question[], answers: Record<number, number>) {
  return categoryOrder.map((category) => {
    const group = qs.filter((q) => q.category === category);
    const correct = group.filter((q) => answers[q.id] === q.answer).length;
    return { category, correct, total: group.length, rate: group.length ? Math.round((correct / group.length) * 100) : 0 };
  });
}

function playTone(mute: boolean, frequency = 520, duration = 0.08) {
  if (mute || typeof window === "undefined") return;
  const AudioCtx = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.frequency.value = frequency;
  oscillator.type = "square";
  gain.gain.setValueAtTime(0.06, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start();
  oscillator.stop(ctx.currentTime + duration);
}

function Avatar({ level = 1 }: { level?: number }) {
  return (
    <div className="avatar" role="img" aria-label={`レベル${level}のデフォルメ電気作業員`}>
      <span className="avatar-glow" />
      <span className="avatar-arm left" />
      <span className="avatar-arm right" />
      <span className="avatar-body"><span className="avatar-harness" /><span className="avatar-belt" /></span>
      <span className="avatar-head"><i className="eye left" /><i className="eye right" /><i className="smile" /></span>
      <span className="helmet"><i className="helmet-bolt">ϟ</i></span>
      <span className="tester">ϟ</span>
    </div>
  );
}

function BoltIcon() {
  return <span className="bolt-icon" aria-hidden="true">ϟ</span>;
}

function BottomNav({ view, setView, hasAttempt }: { view: View; setView: (v: View) => void; hasAttempt: boolean }) {
  const items: { key: View; icon: string; label: string }[] = [
    { key: "home", icon: "⌂", label: "ホーム" },
    { key: "book", icon: "▤", label: "学習" },
    { key: "analysis", icon: "▥", label: "分析" },
    { key: "review", icon: "✓", label: "教材" },
    { key: "exam", icon: "▦", label: "CBT" },
  ];
  return (
    <nav className="bottom-nav" aria-label="メインメニュー">
      {items.map((item) => (
        <button
          key={item.key}
          className={view === item.key ? "active" : ""}
          onClick={() => {
            if ((item.key === "analysis" || item.key === "review") && !hasAttempt) setView("home");
            else setView(item.key);
          }}
        >
          <span>{item.icon}</span>{item.label}
        </button>
      ))}
    </nav>
  );
}

export default function Home() {
  const [profile, setProfile] = useState<Profile>(initialProfile);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>("home");
  const [mode, setMode] = useState<Mode>("diagnostic");
  const [examQuestions, setExamQuestions] = useState<Question[]>(questions);
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [confidence, setConfidence] = useState<Record<number, Confidence>>({});
  const [flagged, setFlagged] = useState<number[]>([]);
  const [memos, setMemos] = useState<Record<number, string>>({});
  const [times, setTimes] = useState<Record<number, number>>({});
  const [remaining, setRemaining] = useState(120 * 60);
  const [showGrid, setShowGrid] = useState(false);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [explainTab, setExplainTab] = useState<"normal" | "easy" | "detail" | "trap" | "visual" | "memory">("normal");
  const [similarQuestion, setSimilarQuestion] = useState<Question | null>(null);
  const [similarAnswer, setSimilarAnswer] = useState<number | null>(null);
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcText, setCalcText] = useState("");
  const enteredAt = useRef(Date.now());
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      try { setProfile({ ...initialProfile, ...JSON.parse(raw) }); } catch { /* ignore broken local data */ }
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) localStorage.setItem(storageKey, JSON.stringify(profile));
  }, [profile, loaded]);

  useEffect(() => {
    if (view !== "exam") return;
    const timer = window.setInterval(() => setRemaining((r) => Math.max(0, r - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [view]);

  useEffect(() => {
    if (view === "exam" && remaining === 0) finishExam(true);
  }, [remaining, view]);

  useEffect(() => {
    enteredAt.current = Date.now();
  }, [current]);

  const lastAttempt = profile.attempts.at(-1);
  const level = levelFromXp(profile.xp);
  const levelProgress = profile.xp % 400;

  const currentQuestion = examQuestions[current];
  const wrongQuestions = useMemo(() => {
    if (!lastAttempt) return [];
    return questions.filter((q) => lastAttempt.questionIds.includes(q.id) && lastAttempt.answers[q.id] !== q.answer);
  }, [lastAttempt]);

  function startExam(nextMode: Mode) {
    const picked = nextMode === "daily"
      ? [...wrongQuestions, ...questions.filter((q) => !wrongQuestions.some((w) => w.id === q.id))].slice(0, 12)
      : questions;
    setMode(nextMode);
    setExamQuestions(picked);
    setCurrent(0);
    setAnswers({});
    setConfidence({});
    setFlagged([]);
    setMemos({});
    setTimes({});
    setRemaining(nextMode === "daily" ? 10 * 60 : 120 * 60);
    setShowGrid(false);
    setView("exam");
    enteredAt.current = Date.now();
  }

  function recordElapsed(id: number) {
    const elapsed = Math.max(1, Math.round((Date.now() - enteredAt.current) / 1000));
    setTimes((t) => ({ ...t, [id]: (t[id] || 0) + elapsed }));
    enteredAt.current = Date.now();
  }

  function moveTo(index: number) {
    if (currentQuestion) recordElapsed(currentQuestion.id);
    setCurrent(Math.max(0, Math.min(examQuestions.length - 1, index)));
    setShowGrid(false);
  }

  function finishExam(force = false) {
    if (currentQuestion) recordElapsed(currentQuestion.id);
    const unanswered = examQuestions.length - Object.keys(answers).length;
    if (!force && unanswered > 0 && !window.confirm(`未回答が${unanswered}問あります。採点しますか？`)) return;
    const score = scoreOf(examQuestions, answers);
    const attempt: Attempt = {
      date: new Date().toISOString(), mode,
      questionIds: examQuestions.map((q) => q.id), answers, confidence, times, score,
    };
    const earnedXp = score * 12 + (mode === "diagnostic" ? 100 : 30);
    const earnedCoins = score * 3;
    const restoration = Math.min(100, Math.max(profile.restoration, Math.round((score / examQuestions.length) * 100)));
    setProfile((p) => ({
      ...p,
      xp: p.xp + earnedXp,
      coins: p.coins + earnedCoins,
      restoration,
      streak: Math.max(1, p.streak + (mode === "daily" ? 1 : 0)),
      attempts: [...p.attempts, attempt],
    }));
    playTone(profile.mute, score >= Math.ceil(examQuestions.length * 0.6) ? 880 : 440, 0.2);
    setReviewIndex(0);
    setView("result");
  }

  function selectAnswer(index: number) {
    setAnswers((a) => ({ ...a, [currentQuestion.id]: index }));
    playTone(profile.mute, 360, 0.04);
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `denko-quest-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function importBackup(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const next = JSON.parse(String(reader.result));
        setProfile({ ...initialProfile, ...next });
        alert("学習履歴を復元しました。");
      } catch { alert("バックアップファイルを読み込めませんでした。"); }
    };
    reader.readAsText(file);
  }

  function resetData() {
    if (!window.confirm("学習履歴をすべて初期化しますか？この操作は戻せません。")) return;
    setProfile(initialProfile);
    localStorage.removeItem(storageKey);
    setView("home");
  }

  function calculate() {
    const normalized = calcText.replaceAll("×", "*").replaceAll("÷", "/").replaceAll("＋", "+").replaceAll("−", "-");
    const tokens = normalized.match(/\d+(?:\.\d+)?|[+\-*/]/g);
    if (!tokens?.length || tokens.join("") !== normalized) return setCalcText("エラー");
    let value = Number(tokens[0]);
    for (let i = 1; i < tokens.length; i += 2) {
      const op = tokens[i];
      const next = Number(tokens[i + 1]);
      if (!Number.isFinite(next)) return setCalcText("エラー");
      if (op === "+") value += next;
      else if (op === "-") value -= next;
      else if (op === "*") value *= next;
      else if (op === "/") value = next === 0 ? NaN : value / next;
    }
    setCalcText(Number.isFinite(value) ? String(Math.round(value * 1000000) / 1000000) : "エラー");
  }

  function openReview(index = 0) {
    setReviewIndex(index);
    setExplainTab("normal");
    setSimilarQuestion(null);
    setSimilarAnswer(null);
    setView("review");
  }

  function pickSimilar(q: Question) {
    const next = questions.find((item) => item.id !== q.id && item.topic === q.topic)
      || questions.find((item) => item.id !== q.id && item.category === q.category)
      || questions[(q.id + 7) % questions.length];
    setSimilarQuestion(next);
    setSimilarAnswer(null);
  }

  if (!loaded) return <main className="loading">ボルトシティへ接続中…</main>;

  if (view === "exam") {
    return (
      <main className="cbt-shell">
        <header className="cbt-header">
          <div><strong>第二種電気工事士 学科試験</strong><span>{mode === "daily" ? "10分クエスト" : "CBT試用版"}</span></div>
          <button className="timer" aria-label="残り時間">残り {formatTime(remaining)}</button>
        </header>
        <div className="cbt-layout">
          <section className="question-panel">
            <div className="question-meta">
              <span>問題 {current + 1} / {examQuestions.length}</span>
              <span>{currentQuestion.category}・{currentQuestion.topic}</span>
            </div>
            <h1>{currentQuestion.prompt}</h1>
            {currentQuestion.visual && <pre className="diagram">{currentQuestion.visual}</pre>}
            <div className="choices" role="radiogroup" aria-label="選択肢">
              {currentQuestion.options.map((option, index) => (
                <button key={option} className={answers[currentQuestion.id] === index ? "selected" : ""} onClick={() => selectAnswer(index)}>
                  <span>{index + 1}</span>{option}
                </button>
              ))}
            </div>
            <div className="confidence-row">
              <span>自信度</span>
              {(["確信", "迷った", "勘"] as Confidence[]).map((item) => (
                <button key={item} className={confidence[currentQuestion.id] === item ? "active" : ""} onClick={() => setConfidence((c) => ({ ...c, [currentQuestion.id]: item }))}>{item}</button>
              ))}
            </div>
            <details className="memo">
              <summary>メモを開く</summary>
              <textarea value={memos[currentQuestion.id] || ""} onChange={(e) => setMemos((m) => ({ ...m, [currentQuestion.id]: e.target.value }))} placeholder="計算や考え方をメモできます" />
            </details>
            {mode === "daily" && <details className="study-hint"><summary>段階ヒントを見る</summary><p>{currentQuestion.hint}</p></details>}
            {mode === "daily" && <button className="text-button" onClick={() => setCalcOpen(true)}>学習用電卓</button>}
          </section>
          <aside className={`question-grid-panel ${showGrid ? "open" : ""}`}>
            <div className="grid-head"><strong>問題一覧</strong><button onClick={() => setShowGrid(false)}>閉じる</button></div>
            <div className="question-grid">
              {examQuestions.map((q, index) => (
                <button key={q.id} onClick={() => moveTo(index)} className={`${index === current ? "current" : ""} ${answers[q.id] !== undefined ? "answered" : ""} ${flagged.includes(q.id) ? "flagged" : ""}`}>{index + 1}</button>
              ))}
            </div>
            <div className="grid-legend"><span>● 回答済み</span><span>◆ 見直し</span></div>
          </aside>
        </div>
        <footer className="cbt-footer">
          <button onClick={() => moveTo(current - 1)} disabled={current === 0}>前へ</button>
          <button className={flagged.includes(currentQuestion.id) ? "flag-on" : ""} onClick={() => setFlagged((f) => f.includes(currentQuestion.id) ? f.filter((id) => id !== currentQuestion.id) : [...f, currentQuestion.id])}>◆ 見直す</button>
          <button onClick={() => setShowGrid(true)}>一覧</button>
          {current < examQuestions.length - 1 ? <button className="next" onClick={() => moveTo(current + 1)}>次へ</button> : <button className="finish" onClick={() => finishExam()}>採点する</button>}
        </footer>
        {calcOpen && <div className="modal-backdrop"><div className="calculator"><div className="modal-head"><strong>学習用電卓</strong><button onClick={() => setCalcOpen(false)}>×</button></div><input value={calcText} readOnly placeholder="0" /><div className="calc-grid">{["7","8","9","÷","4","5","6","×","1","2","3","−","0",".","⌫","＋","C","＝"].map((k) => <button key={k} className={k === "＝" ? "equals" : ""} onClick={() => k === "C" ? setCalcText("") : k === "⌫" ? setCalcText((t) => t.slice(0,-1)) : k === "＝" ? calculate() : setCalcText((t) => t === "エラー" ? k : t + k)}>{k}</button>)}</div><p>本番CBTでは電卓は使えません。</p></div></div>}
      </main>
    );
  }

  if (view === "result") {
    const attempt = profile.attempts.at(-1)!;
    const qs = questions.filter((q) => attempt.questionIds.includes(q.id));
    const score = attempt.score;
    const percent = Math.round((score / qs.length) * 100);
    const passed = percent >= 60;
    const stats = categoryStats(qs, attempt.answers);
    return (
      <main className="app-shell result-shell">
        <section className={`result-hero ${passed ? "passed" : ""}`}>
          <div className="result-rays" />
          <span className="result-kicker">MISSION COMPLETE</span>
          <Avatar level={level} />
          <h1>{passed ? "合格圏へ通電！" : "弱点回路を発見！"}</h1>
          <p>{passed ? "この調子で合格圏を安定させよう。" : "あと少し。修復すべき回路が見えました。"}</p>
          <div className="score-dial"><strong>{score}</strong><span>/ {qs.length}問</span><em>{percent}点相当</em></div>
          <div className="reward-row"><span>+{score * 12 + (attempt.mode === "diagnostic" ? 100 : 30)} XP</span><span>+{score * 3} COIN</span></div>
        </section>
        <section className="panel category-summary">
          <div className="section-title"><div><small>SKILL SCAN</small><h2>科目別結果</h2></div><button onClick={() => setView("analysis")}>詳しく分析</button></div>
          {stats.map((item) => <div className="skill-row" key={item.category}><span>{item.category}</span><div><i style={{ width: `${item.rate}%` }} /></div><strong>{item.correct}/{item.total}</strong></div>)}
        </section>
        <section className="result-actions">
          <button className="primary-action" onClick={() => openReview(0)} disabled={wrongQuestions.length === 0}>間違いを修復する <span>{wrongQuestions.length}問</span></button>
          <button className="secondary-action" onClick={() => setView("home")}>ボルトシティへ戻る</button>
        </section>
      </main>
    );
  }

  if (view === "review") {
    if (!lastAttempt || wrongQuestions.length === 0) return (
      <main className="app-shell simple-page"><Header profile={profile} setProfile={setProfile} setView={setView} /><section className="empty panel"><BoltIcon /><h1>修復待ちはありません</h1><p>現在のミスノートは空です。新しいクエストに挑戦しましょう。</p><button className="primary-action" onClick={() => setView("home")}>ホームへ</button></section><BottomNav view={view} setView={setView} hasAttempt={!!lastAttempt} /></main>
    );
    const q = wrongQuestions[Math.min(reviewIndex, wrongQuestions.length - 1)];
    const userAnswer = lastAttempt.answers[q.id];
    const body = explainTab === "normal" ? q.explanation : explainTab === "easy" ? q.easy : explainTab === "detail" ? q.detail : explainTab === "trap" ? q.trap : explainTab === "memory" ? q.mnemonic : "図の電流経路・接続関係を順番に確認します。";
    return (
      <main className="app-shell review-page">
        <Header profile={profile} setProfile={setProfile} setView={setView} />
        <section className="review-progress"><span>回路修復 {reviewIndex + 1}/{wrongQuestions.length}</span><div><i style={{ width: `${((reviewIndex + 1) / wrongQuestions.length) * 100}%` }} /></div></section>
        <section className="panel review-card">
          <span className="topic-chip">{q.category}・{q.topic}</span>
          <h1>{q.prompt}</h1>
          {q.visual && <pre className="diagram">{q.visual}</pre>}
          <div className="answer-compare"><div className="wrong"><small>あなたの回答</small><strong>{userAnswer === undefined ? "未回答" : `${userAnswer + 1}. ${q.options[userAnswer]}`}</strong></div><div className="right"><small>正解</small><strong>{q.answer + 1}. {q.options[q.answer]}</strong></div></div>
          <div className="explain-tabs">
            <button className={explainTab === "normal" ? "active" : ""} onClick={() => setExplainTab("normal")}>通常解説</button>
            <button className={explainTab === "easy" ? "active" : ""} onClick={() => setExplainTab("easy")}>もっと簡単に</button>
            <button className={explainTab === "detail" ? "active" : ""} onClick={() => setExplainTab("detail")}>じっくり丁寧に</button>
            <button className={explainTab === "trap" ? "active" : ""} onClick={() => setExplainTab("trap")}>間違いの理由</button>
            {q.visual && <button className={explainTab === "visual" ? "active" : ""} onClick={() => setExplainTab("visual")}>図で説明</button>}
            <button className={explainTab === "memory" ? "active" : ""} onClick={() => setExplainTab("memory")}>覚え方</button>
          </div>
          <div className="explanation"><BoltIcon /><div><p>{body}</p>{explainTab === "visual" && q.visual && <pre className="diagram compact">{q.visual}</pre>}</div>{explainTab === "detail" && <div className="memory-tip"><strong>覚え方</strong>{q.mnemonic}</div>}</div>
          <div className="source">根拠：{q.source}</div>
          {!similarQuestion ? <button className="primary-action" onClick={() => pickSimilar(q)}>類題を出す</button> : <div className="similar-box"><small>RECOVERY QUESTION</small><h2>{similarQuestion.prompt}</h2>{similarQuestion.visual && <pre className="diagram compact">{similarQuestion.visual}</pre>}<div className="mini-choices">{similarQuestion.options.map((opt, idx) => <button key={opt} className={similarAnswer === idx ? (idx === similarQuestion.answer ? "correct" : "incorrect") : ""} onClick={() => { setSimilarAnswer(idx); playTone(profile.mute, idx === similarQuestion.answer ? 760 : 220, .1); }}>{idx + 1}. {opt}</button>)}</div>{similarAnswer !== null && <p className={similarAnswer === similarQuestion.answer ? "recovered" : "retry"}>{similarAnswer === similarQuestion.answer ? "回路修復！理解を確認できました。" : `もう一歩。ヒント：${similarQuestion.hint}`}</p>}</div>}
        </section>
        <div className="review-nav"><button onClick={() => { setReviewIndex(Math.max(0, reviewIndex - 1)); setSimilarQuestion(null); setExplainTab("normal"); }} disabled={reviewIndex === 0}>前のミス</button><button className="next" onClick={() => { if (reviewIndex < wrongQuestions.length - 1) { setReviewIndex(reviewIndex + 1); setSimilarQuestion(null); setSimilarAnswer(null); setExplainTab("normal"); } else setView("home"); }}>{reviewIndex < wrongQuestions.length - 1 ? "次のミス" : "修復を終了"}</button></div>
      </main>
    );
  }

  if (view === "analysis") {
    if (!lastAttempt) { setView("home"); return null; }
    const qs = questions.filter((q) => lastAttempt.questionIds.includes(q.id));
    const stats = categoryStats(qs, lastAttempt.answers);
    const predicted = Math.round((lastAttempt.score / qs.length) * 50);
    const avgTime = Math.round(Object.values(lastAttempt.times).reduce((a, b) => a + b, 0) / Math.max(1, Object.keys(lastAttempt.times).length));
    return (
      <main className="app-shell analysis-page">
        <Header profile={profile} setProfile={setProfile} setView={setView} />
        <section className="analysis-hero panel"><small>PASS PREDICTION</small><div className="prediction"><strong>{Math.max(0, predicted - 3)}〜{Math.min(50, predicted + 3)}</strong><span>/50問</span></div><p>中央予測 {predicted}問・分析精度 {Math.min(92, 40 + lastAttempt.questionIds.length)}%</p><div className="pass-line"><i style={{ width: `${Math.min(100, (predicted / 50) * 100)}%` }} /><b>合格目安 30問</b></div></section>
        <section className="panel"><div className="section-title"><div><small>MASTERY MAP</small><h2>習熟度マップ</h2></div></div>{stats.map((item) => <article className="mastery-card" key={item.category}><div><strong>{item.category}</strong><span>{item.rate >= 75 ? "安定" : item.rate >= 55 ? "要点検" : "優先修復"}</span></div><div className="three-meters"><label>理解度<i><b style={{ width: `${item.rate}%` }} /></i><em>{item.rate}</em></label><label>定着度<i><b style={{ width: `${Math.max(10, item.rate - 12)}%` }} /></i><em>{Math.max(10, item.rate - 12)}</em></label><label>本番力<i><b style={{ width: `${Math.max(8, item.rate - (avgTime > 75 ? 18 : 7))}%` }} /></i><em>{Math.max(8, item.rate - (avgTime > 75 ? 18 : 7))}</em></label></div></article>)}</section>
        <section className="insight-grid"><article className="panel"><small>平均回答時間</small><strong>{avgTime}秒</strong><p>{avgTime > 75 ? "計算問題の時間短縮が得点を安定させます。" : "本番ペースに近い速度です。"}</p></article><article className="panel"><small>確信した誤答</small><strong>{wrongQuestions.filter((q) => lastAttempt.confidence[q.id] === "確信").length}問</strong><p>思い込みの可能性があるため優先復習します。</p></article></section>
        <BottomNav view={view} setView={setView} hasAttempt />
      </main>
    );
  }

  if (view === "book") {
    return (
      <main className="app-shell simple-page"><Header profile={profile} setProfile={setProfile} setView={setView} /><section className="page-heading"><small>PERSONAL TEXTBOOK</small><h1>あなた専用教材</h1><p>問題から必要な知識へ戻る、弱点優先の教材です。</p></section><section className="topic-list">{categoryOrder.map((cat) => { const wrong = wrongQuestions.filter((q) => q.category === cat).length; return <button className="panel" key={cat} onClick={() => lastAttempt && openReview(Math.max(0, wrongQuestions.findIndex((q) => q.category === cat)))}><span className="district-icon">ϟ</span><span><strong>{cat}</strong><small>{wrong ? `修復待ち ${wrong}問` : "現在は安定"}</small></span><em>›</em></button>; })}</section><BottomNav view={view} setView={setView} hasAttempt={!!lastAttempt} /></main>
    );
  }

  if (view === "settings") {
    return (
      <main className="app-shell simple-page"><Header profile={profile} setProfile={setProfile} setView={setView} /><section className="page-heading"><small>CONTROL ROOM</small><h1>設定・バックアップ</h1></section><section className="settings-list panel"><button onClick={() => setProfile((p) => ({ ...p, mute: !p.mute }))}><span>効果音</span><strong>{profile.mute ? "消音中" : "ON"}</strong></button><button onClick={exportBackup}><span>学習履歴を保存</span><strong>書き出す</strong></button><button onClick={() => importRef.current?.click()}><span>学習履歴を復元</span><strong>読み込む</strong></button><input ref={importRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importBackup(e.target.files[0])} /><button className="danger" onClick={resetData}><span>最初からやり直す</span><strong>初期化</strong></button></section><button className="secondary-action" onClick={() => setView("home")}>ホームへ戻る</button></main>
    );
  }

  return (
    <main className="app-shell home-page">
      <Header profile={profile} setProfile={setProfile} setView={setView} />
      <section className="city-hero panel">
        <div className="city-silhouette"><i /><i /><i /><i /><i /></div>
        <div className="city-copy"><span className="live-dot">ボルトシティ稼働中</span><h1>{lastAttempt ? "あと1問を、\n取りにいこう。" : "最初の50問で、\n弱点回路を探そう。"}</h1><p>{lastAttempt ? "あなたの結果から今日の修復任務を編成しました。" : "本番形式の診断後、あなた専用の学習が始まります。"}</p></div>
        <Avatar level={level} />
        <div className="xp-strip"><strong>Lv.{level}</strong><div><i style={{ width: `${(levelProgress / 400) * 100}%` }} /></div><span>{levelProgress}/400</span></div>
      </section>
      <section className="mission panel">
        <div className="mission-top"><span>TODAY&apos;S MISSION</span><em>{lastAttempt ? "約10分" : "50問・120分"}</em></div>
        <h2>{lastAttempt ? "今日の10分クエスト" : "初回実力診断CBT"}</h2>
        <p>{lastAttempt ? `修復待ち${wrongQuestions.length}問を中心に12問を編成。` : "一般30問＋配線図20問。正誤は最後にまとめて表示します。"}</p>
        {lastAttempt && <div className="weak-tags">{categoryStats(questions.filter((q) => lastAttempt.questionIds.includes(q.id)), lastAttempt.answers).sort((a,b) => a.rate-b.rate).slice(0,2).map((s) => <span key={s.category}>{s.category}</span>)}</div>}
        <button className="primary-action" onClick={() => startExam(lastAttempt ? "daily" : "diagnostic")}><BoltIcon />{lastAttempt ? "クエスト開始" : "50問診断を開始"}</button>
      </section>
      <section className="home-stats">
        <article className="panel"><small>推定本番得点</small><strong>{lastAttempt ? `${Math.round((lastAttempt.score / lastAttempt.questionIds.length) * 50)}/50` : "--/50"}</strong><span>{lastAttempt ? `${Math.round((lastAttempt.score / lastAttempt.questionIds.length) * 100)}点相当` : "診断後に表示"}</span></article>
        <article className="panel"><small>連続学習</small><strong>{profile.streak}日</strong><span>{profile.streak ? "今日も通電中" : "今日から開始"}</span></article>
        <article className="panel"><small>都市復旧率</small><strong>{profile.restoration}%</strong><div className="tiny-meter"><i style={{ width: `${profile.restoration}%` }} /></div></article>
      </section>
      {lastAttempt && <section className="quick-actions"><button className="panel" onClick={() => startExam("cbt")}><span>▦</span><strong>50問CBT</strong><small>本番形式で再挑戦</small></button><button className="panel" onClick={() => setView("analysis")}><span>▥</span><strong>弱点分析</strong><small>細かな習熟度を見る</small></button><button className="panel" onClick={() => openReview(0)}><span>✓</span><strong>ミスノート</strong><small>{wrongQuestions.length}問を修復</small></button></section>}
      <BottomNav view={view} setView={(v) => v === "exam" ? startExam("cbt") : setView(v)} hasAttempt={!!lastAttempt} />
    </main>
  );
}

function Header({ profile, setProfile, setView }: { profile: Profile; setProfile: React.Dispatch<React.SetStateAction<Profile>>; setView: (v: View) => void }) {
  return (
    <header className="topbar"><button className="brand" onClick={() => setView("home")}><BoltIcon /><span><small>VOLT CITY</small><strong>電工クエスト</strong></span></button><div className="top-actions"><span className="coin">● {profile.coins}</span><button className="sound" onClick={() => setProfile((p) => ({ ...p, mute: !p.mute }))} aria-label={profile.mute ? "効果音をオンにする" : "消音する"}>{profile.mute ? "◧" : "◖"}</button><button className="gear" onClick={() => setView("settings")} aria-label="設定">⚙</button></div></header>
  );
}

import React, { useEffect, useMemo, useState } from "react";

/**
 * MÖLKKY SCOREBOARD — GitHub Pages-ready (Team/Individual modes)
 * - 公式ルール: 50点ピッタリで勝利 / 50超えは25点へ戻す / 3回連続ミスで失格
 * - モード: 個人戦 / チーム戦 を切替可能
 * - 参加メンバーはプリセットから選択: 
 *   たいち / まき / れっど / しーちゃん / みさと / たか / はる / ふうか / くにさん / あっくん / なほ / うた / ぜん / いない(=自由入力)
 * - チーム戦: チーム名、メンバー編集(プリセット+自由入力)、スコアはチームごと
 * - 個人戦: 選んだメンバーがそのまま“1人=1チーム”として参加
 * - アンドゥ/リセット/ローカル保存(自動)/ハウスルール切替
 * - モバイルファーストUI(Tailwind)
 */

// ===== Types =====

type Member = {
  id: string;
  name: string;
  presetKey?: string; // e.g. "たいち" | "いない"
  isCustom?: boolean;
};

type Team = {
  id: string;
  name: string; // 表示名(未入力ならメンバー名連結)
  members: Member[];
  score: number;
  misses: number; // consecutive misses
  eliminated: boolean;
};

type TurnRecord = {
  teamId: string;
  delta: number; // points added this turn (0 allowed)
  type: "single" | "multi" | "miss";
  prevScore: number;
  prevMisses: number;
  prevEliminated: boolean;
};

// ===== Roster =====

const ROSTER = [
  "たいち","まき","れっど","しーちゃん","みさと","たか","はる","ふうか","くにさん","あっくん","なほ","うた","ぜん","いない"
] as const;

// ===== Helpers =====

const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

const memberFromPreset = (key: typeof ROSTER[number]): Member => {
  if (key === "いない") {
    return { id: uid(), name: "", presetKey: key, isCustom: true };
  }
  return { id: uid(), name: key, presetKey: key, isCustom: false };
};

const autoTeamName = (t: Team) => t.name.trim() || (t.members.length ? t.members.map(m => m.name || "?").join("・") : "");

// ===== Local Storage =====

const STORAGE_KEY = "molkky-scoreboard-v2"; // v2: modes & roster

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function saveState(state: any) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (_) {}
}

// ===== UI Subcomponents =====

const MemberPicker: React.FC<{
  value: Member;
  onChange: (m: Member) => void;
}> = ({ value, onChange }) => {
  return (
    <div className="flex items-center gap-2">
      <select
        className="w-40 rounded-lg border px-2 py-1 text-sm"
        value={value.presetKey ?? (value.isCustom ? "いない" : value.name)}
        onChange={(e) => {
          const key = e.target.value as typeof ROSTER[number];
          const next = memberFromPreset(key);
          // カスタムを選んだ場合は現入力名を維持
          if (key === "いない") next.name = value.isCustom ? value.name : "";
          onChange({ ...next });
        }}
      >
        {ROSTER.map((r) => (
          <option key={r} value={r}>{r}</option>
        ))}
      </select>
      {(value.isCustom || value.presetKey === "いない") && (
        <input
          className="w-40 rounded-lg border px-2 py-1 text-sm"
          placeholder="自由入力"
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value, isCustom: true, presetKey: "いない" })}
        />
      )}
    </div>
  );
};

// ===== Main Component =====

export default function App() {
  // Modes
  const [gameMode, setGameMode] = useState<"individual" | "team">("individual");

  // Teams / Players
  const [teams, setTeams] = useState<Team[]>([
    { id: uid(), name: "", members: [memberFromPreset("たいち")], score: 0, misses: 0, eliminated: false },
    { id: uid(), name: "", members: [memberFromPreset("まき")], score: 0, misses: 0, eliminated: false },
  ]);

  // Turn/History
  const [currentIdx, setCurrentIdx] = useState(0);
  const [history, setHistory] = useState<TurnRecord[]>([]);
  const [started, setStarted] = useState(false);
  const [winnerId, setWinnerId] = useState<string | null>(null);

  // Input
  const [mode, setMode] = useState<"single" | "multi">("single");
  const [value, setValue] = useState<number | "">("");

  // Options / House rules
  const [optEliminateOn3Miss, setOptEliminateOn3Miss] = useState(true);
  const [optResetTo25OnBust, setOptResetTo25OnBust] = useState(true);
  const [optRequireExact50, setOptRequireExact50] = useState(true);

  // Persist / Hydrate
  useEffect(() => {
    const saved = loadState();
    if (saved) {
      setTeams(saved.teams);
      setCurrentIdx(saved.currentIdx);
      setHistory(saved.history);
      setStarted(saved.started);
      setWinnerId(saved.winnerId);
      setMode(saved.mode ?? "single");
      setValue("");
      setOptEliminateOn3Miss(saved.optEliminateOn3Miss ?? true);
      setOptResetTo25OnBust(saved.optResetTo25OnBust ?? true);
      setOptRequireExact50(saved.optRequireExact50 ?? true);
      setGameMode(saved.gameMode ?? "individual");
    }
  }, []);

  useEffect(() => {
    saveState({
      teams,
      currentIdx,
      history,
      started,
      winnerId,
      mode,
      optEliminateOn3Miss,
      optResetTo25OnBust,
      optRequireExact50,
      gameMode,
    });
  }, [teams, currentIdx, history, started, winnerId, mode, optEliminateOn3Miss, optResetTo25OnBust, optRequireExact50, gameMode]);

  const activeTeams = useMemo(() => teams.filter((t) => !t.eliminated), [teams]);
  const currentTeam = activeTeams[currentIdx] ?? null;

  // Utilities
  const nextActiveIndex = (idx: number) => {
    if (activeTeams.length === 0) return 0;
    return (idx + 1) % activeTeams.length;
  };

  const setTeam = (id: string, updater: (t: Team) => Team) => {
    setTeams((prev) => prev.map((t) => (t.id === id ? updater({ ...t }) : t)));
  };

  // Config helpers
  const addTeam = () => {
    if (gameMode === "team") {
      setTeams((prev) => [
        ...prev,
        { id: uid(), name: `Team ${String.fromCharCode(65 + prev.length)}`, members: [memberFromPreset("いない")], score: 0, misses: 0, eliminated: false },
      ]);
    } else {
      // individual: 1人=1チーム
      setTeams((prev) => [
        ...prev,
        { id: uid(), name: "", members: [memberFromPreset("いない")], score: 0, misses: 0, eliminated: false },
      ]);
    }
  };

  const removeTeam = (id: string) => {
    setTeams((prev) => prev.filter((t) => t.id !== id));
    setCurrentIdx(0);
  };

  const addMemberToTeam = (teamId: string) => {
    setTeam(teamId, (x) => ({ ...x, members: [...x.members, memberFromPreset("いない")] }));
  };

  const removeMemberFromTeam = (teamId: string, memberId: string) => {
    setTeam(teamId, (x) => ({ ...x, members: x.members.filter((m) => m.id !== memberId) }));
  };

  const resetGame = () => {
    setTeams((prev) => prev.map((t) => ({ ...t, score: 0, misses: 0, eliminated: false })));
    setCurrentIdx(0);
    setHistory([]);
    setStarted(false);
    setWinnerId(null);
    setValue("");
  };

  // Core Rules
  const applyTurn = (team: Team, delta: number, type: TurnRecord["type"]) => {
    const prev: TurnRecord = {
      teamId: team.id,
      delta,
      type,
      prevScore: team.score,
      prevMisses: team.misses,
      prevEliminated: team.eliminated,
    };

    let newScore = team.score;
    let newMisses = team.misses;
    let newEliminated = team.eliminated;

    if (type === "miss") {
      newMisses = team.misses + 1;
    } else {
      newMisses = 0; // 命中でミスカウントリセット
      newScore = team.score + delta;
      // バースト: 50超え
      if (newScore > 50) {
        if (optRequireExact50) {
          newScore = optResetTo25OnBust ? 25 : clamp(newScore, 0, 50);
        } else {
          newScore = Math.max(newScore, 50);
        }
      }
    }

    if (optEliminateOn3Miss && newMisses >= 3) newEliminated = true;

    setTeam(team.id, () => ({ ...team, score: newScore, misses: newMisses, eliminated: newEliminated }));
    setHistory((h) => [...h, prev]);

    const win = optRequireExact50 ? newScore === 50 : newScore >= 50;
    if (win) {
      setWinnerId(team.id);
      setStarted(true);
      return;
    }

    const afterTeams = teams.map((t) => (t.id === team.id ? { ...t, score: newScore, misses: newMisses, eliminated: newEliminated } : t));
    const survivors = afterTeams.filter((t) => !t.eliminated);
    if (survivors.length === 1 && teams.length > 1) {
      setWinnerId(survivors[0].id);
      setStarted(true);
      return;
    }

    setStarted(true);
    setCurrentIdx((idx) => nextActiveIndex(idx));
  };

  const handleSubmit = () => {
    if (!currentTeam || winnerId) return;
    if (mode === "single") {
      const v = Number(value);
      if (!Number.isFinite(v) || v < 1 || v > 12) return;
      applyTurn(currentTeam, v, "single");
    } else {
      const v = Number(value);
      if (!Number.isFinite(v) || v < 2 || v > 12) return; // 2本以上
      applyTurn(currentTeam, v, "multi");
    }
    setValue("");
  };

  const handleMiss = () => {
    if (!currentTeam || winnerId) return;
    applyTurn(currentTeam, 0, "miss");
  };

  const undo = () => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    const t = teams.find((x) => x.id === last.teamId);
    if (!t) return;
    setTeam(t.id, () => ({ ...t, score: last.prevScore, misses: last.prevMisses, eliminated: last.prevEliminated }));
    setHistory((h) => h.slice(0, -1));
    setWinnerId(null);
    const idxInActive = activeTeams.findIndex((x) => x.id === t.id);
    if (idxInActive >= 0) setCurrentIdx(idxInActive);
  };

  // Render
  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Mölkky Scoreboard</h1>
        <div className="flex items-center gap-2">
          <button onClick={undo} className="rounded-xl border px-3 py-2 text-sm shadow hover:shadow-md disabled:opacity-50" disabled={history.length === 0}>Undo</button>
          <button onClick={resetGame} className="rounded-xl border px-3 py-2 text-sm shadow hover:shadow-md">Reset</button>
        </div>
      </header>

      {/* Mode Selector */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-lg font-semibold">モード</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setGameMode("individual")}
            className={`rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md ${gameMode === "individual" ? "bg-gray-100" : ""}`}
          >
            個人戦
          </button>
          <button
            onClick={() => setGameMode("team")}
            className={`rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md ${gameMode === "team" ? "bg-gray-100" : ""}`}
          >
            チーム戦
          </button>
          <p className="ml-2 text-xs text-gray-500">※進行中でも変更できます（スコアは保持されます）。</p>
        </div>
      </section>

      {/* Teams Config */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{gameMode === "team" ? "チーム設定" : "参加者(個人戦)"}</h2>
          <div className="flex items-center gap-2">
            <button onClick={addTeam} className="rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md" disabled={teams.length >= 12}>
              + {gameMode === "team" ? "チーム追加" : "参加者追加"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {teams.map((t, i) => (
            <div key={t.id} className="rounded-xl border p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <input
                  className="min-w-0 flex-1 rounded-lg border px-3 py-2"
                  value={t.name}
                  onChange={(e) => setTeam(t.id, (x) => ({ ...x, name: e.target.value }))}
                  placeholder={gameMode === "team" ? `Team ${String.fromCharCode(65 + i)} 名称(任意)` : "(未入力=メンバー名で表示)"}
                />
                <button className="ml-2 rounded-lg border px-2 py-1 text-xs hover:bg-gray-50" onClick={() => removeTeam(t.id)} disabled={teams.length <= 2}>Remove</button>
              </div>

              {/* Members */}
              <div className="space-y-2">
                {t.members.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2">
                    <MemberPicker
                      value={m}
                      onChange={(next) => setTeam(t.id, (x) => ({ ...x, members: x.members.map(mm => mm.id === m.id ? next : mm) }))}
                    />
                    { (gameMode === "team" || t.members.length > 1) && (
                      <button className="rounded-lg border px-2 py-1 text-xs hover:bg-gray-50" onClick={() => removeMemberFromTeam(t.id, m.id)}>×</button>
                    )}
                  </div>
                ))}
                <div>
                  <button className="rounded-lg border px-2 py-1 text-xs hover:bg-gray-50" onClick={() => addMemberToTeam(t.id)}>
                    + メンバー追加
                  </button>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between">
                <div className="text-2xl font-bold tabular-nums">{t.score}</div>
                <div className="text-sm text-gray-600">
                  {t.eliminated ? (
                    <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs text-gray-600">ELIM</span>
                  ) : t.misses > 0 ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700">MISS×{t.misses}</span>
                  ) : (
                    <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-700">OK</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Options */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-lg font-semibold">Options (House Rules)</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={optEliminateOn3Miss} onChange={(e) => setOptEliminateOn3Miss(e.target.checked)} />
            3回連続ミスで失格
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={optResetTo25OnBust} onChange={(e) => setOptResetTo25OnBust(e.target.checked)} />
            50点超えは25点へ戻す
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={optRequireExact50} onChange={(e) => setOptRequireExact50(e.target.checked)} />
            勝利はピッタリ50点
          </label>
        </div>
      </section>

      {/* Turn Area */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Turn</h2>
          <div className="text-sm text-gray-600">
            {winnerId ? (
              <span>
                Winner: <strong>{autoTeamName(teams.find((t) => t.id === winnerId)! ) || "?"}</strong>
              </span>
            ) : currentTeam ? (
              <span>
                Now: <strong>{autoTeamName(currentTeam) || "?"}</strong>
              </span>
            ) : (
              <span>No active team</span>
            )}
          </div>
        </div>

        {!winnerId && currentTeam && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                className={`rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md ${mode === "single" ? "bg-gray-100" : ""}`}
                onClick={() => setMode("single")}
              >
                単独スキットル (1本=数字)
              </button>
              <button
                className={`rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md ${mode === "multi" ? "bg-gray-100" : ""}`}
                onClick={() => setMode("multi")}
              >
                複数スキットル (本数=点数)
              </button>
              <button className="ml-auto rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md" onClick={handleMiss} title="1本も倒れなかった">ミス (0点)</button>
            </div>

            <div className="flex items-center gap-2">
              <input
                className="w-28 rounded-lg border px-3 py-2 text-right tabular-nums"
                placeholder={mode === "single" ? "1-12" : "2-12"}
                inputMode="numeric"
                value={value}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^0-9]/g, "");
                  setValue(v === "" ? "" : Number(v));
                }}
                onKeyDown={(e) => { if (e.key === "Enter") handleSubmit(); }}
              />
              <button onClick={handleSubmit} className="rounded-xl border px-4 py-2 font-medium shadow hover:shadow-md">送信</button>
            </div>

            <div>
              {mode === "single" ? (
                <>
                  <p className="mb-2 text-sm text-gray-600">素早く選ぶ: 倒した1本の数字</p>
                  <div className="grid grid-cols-6 gap-2">
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                      <button key={n} onClick={() => { setValue(n); handleSubmit(); }} className="rounded-xl border px-3 py-2 text-sm shadow hover:shadow-md active:scale-95">{n}</button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <p className="mb-2 text-sm text-gray-600">素早く選ぶ: 倒した本数</p>
                  <div className="grid grid-cols-6 gap-2">
                    {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => (
                      <button key={n} onClick={() => { setValue(n); handleSubmit(); }} className="rounded-xl border px-3 py-2 text-sm shadow hover:shadow-md active:scale-95">{n}</button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Score Table */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Scoreboard</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-y-2">
            <thead>
              <tr className="text-left text-sm text-gray-600">
                <th className="px-2">#</th>
                <th className="px-2">{gameMode === "team" ? "Team" : "Player"}</th>
                <th className="px-2">Members</th>
                <th className="px-2">Score</th>
                <th className="px-2">Miss</th>
                <th className="px-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((t, i) => {
                const isTurn = currentTeam && t.id === currentTeam.id && !winnerId;
                const displayName = autoTeamName(t) || (gameMode === "team" ? `Team ${String.fromCharCode(65 + i)}` : "?");
                return (
                  <tr key={t.id} className={"rounded-xl " + (isTurn ? "bg-gray-50" : "") }>
                    <td className="px-2 py-2 text-sm text-gray-500">{i + 1}</td>
                    <td className="px-2 py-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{displayName}</span>
                        {isTurn && <span className="rounded-full bg-black/80 px-2 py-0.5 text-xs text-white">NOW</span>}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-xs text-gray-700">{t.members.map(m => m.name || "?").filter(Boolean).join("・")}</td>
                    <td className="px-2 py-2 text-lg font-semibold tabular-nums">{t.score}</td>
                    <td className="px-2 py-2 tabular-nums">{t.misses}</td>
                    <td className="px-2 py-2 text-sm">{t.eliminated ? "ELIMINATED" : "Active"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Quick Rules */}
      <section className="mb-20 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-lg font-semibold">Quick Rules</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
          <li>1本だけ倒れた: そのスキットルの数字が点数</li>
          <li>2本以上倒れた: 倒れた本数が点数</li>
          <li>倒れたスキットルは倒れた場所に立て直す</li>
          <li>50点ピッタリで勝利(オプション変更可)。超えたら25点へ戻る(オプション可)</li>
          <li>3回連続ミスで失格(オプションで無効化可)</li>
        </ul>
      </section>

      <footer className="pb-16 text-center text-xs text-gray-500">
        Built for GitHub Pages · Mölkky Scoreboard · © {new Date().getFullYear()}
      </footer>
    </div>
  );
}
import React, { useEffect, useMemo, useState } from "react";

/**
 * MÖLKKY SCOREBOARD — GitHub Pages-ready (Team/Individual modes)
 * - 公式ルール: 50点ピッタリで勝利 / 50超えは25点へ戻す / 3回連続ミスで失格
 * - モード: 個人戦 / チーム戦 を切替可能
 * - 参加メンバーはプリセットから選択: 
 *   たいち / まき / れっど / しーちゃん / みさと / たか / はる / ふうか / くにさん / あっくん / なほ / うた / ぜん / いない(=自由入力)
 * - チーム戦: チーム名、メンバー編集(プリセット+自由入力)、スコアはチームごと
 * - 個人戦: 選んだメンバーがそのまま“1人=1チーム”として参加
 * - アンドゥ/リセット/ローカル保存(自動)/ハウスルール切替
 * - モバイルファーストUI(Tailwind)
 */

// ===== Types =====

type Member = {
  id: string;
  name: string;
  presetKey?: string; // e.g. "たいち" | "いない"
  isCustom?: boolean;
};

type Team = {
  id: string;
  name: string; // 表示名(未入力ならメンバー名連結)
  members: Member[];
  score: number;
  misses: number; // consecutive misses
  eliminated: boolean;
};

type TurnRecord = {
  teamId: string;
  delta: number; // points added this turn (0 allowed)
  type: "single" | "multi" | "miss";
  prevScore: number;
  prevMisses: number;
  prevEliminated: boolean;
};

// ===== Roster =====

const ROSTER = [
  "たいち","まき","れっど","しーちゃん","みさと","たか","はる","ふうか","くにさん","あっくん","なほ","うた","ぜん","いない"
] as const;

// ===== Helpers =====

const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

const memberFromPreset = (key: typeof ROSTER[number]): Member => {
  if (key === "いない") {
    return { id: uid(), name: "", presetKey: key, isCustom: true };
  }
  return { id: uid(), name: key, presetKey: key, isCustom: false };
};

const autoTeamName = (t: Team) => t.name.trim() || (t.members.length ? t.members.map(m => m.name || "?").join("・") : "");

// ===== Local Storage =====

const STORAGE_KEY = "molkky-scoreboard-v2"; // v2: modes & roster

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function saveState(state: any) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (_) {}
}

// ===== UI Subcomponents =====

const MemberPicker: React.FC<{
  value: Member;
  onChange: (m: Member) => void;
}> = ({ value, onChange }) => {
  return (
    <div className="flex items-center gap-2">
      <select
        className="w-40 rounded-lg border px-2 py-1 text-sm"
        value={value.presetKey ?? (value.isCustom ? "いない" : value.name)}
        onChange={(e) => {
          const key = e.target.value as typeof ROSTER[number];
          const next = memberFromPreset(key);
          // カスタムを選んだ場合は現入力名を維持
          if (key === "いない") next.name = value.isCustom ? value.name : "";
          onChange({ ...next });
        }}
      >
        {ROSTER.map((r) => (
          <option key={r} value={r}>{r}</option>
        ))}
      </select>
      {(value.isCustom || value.presetKey === "いない") && (
        <input
          className="w-40 rounded-lg border px-2 py-1 text-sm"
          placeholder="自由入力"
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value, isCustom: true, presetKey: "いない" })}
        />
      )}
    </div>
  );
};

// ===== Main Component =====

export default function App() {
  // Modes
  const [gameMode, setGameMode] = useState<"individual" | "team">("individual");

  // Teams / Players
  const [teams, setTeams] = useState<Team[]>([
    { id: uid(), name: "", members: [memberFromPreset("たいち")], score: 0, misses: 0, eliminated: false },
    { id: uid(), name: "", members: [memberFromPreset("まき")], score: 0, misses: 0, eliminated: false },
  ]);

  // Turn/History
  const [currentIdx, setCurrentIdx] = useState(0);
  const [history, setHistory] = useState<TurnRecord[]>([]);
  const [started, setStarted] = useState(false);
  const [winnerId, setWinnerId] = useState<string | null>(null);

  // Input
  const [mode, setMode] = useState<"single" | "multi">("single");
  const [value, setValue] = useState<number | "">("");

  // Options / House rules
  const [optEliminateOn3Miss, setOptEliminateOn3Miss] = useState(true);
  const [optResetTo25OnBust, setOptResetTo25OnBust] = useState(true);
  const [optRequireExact50, setOptRequireExact50] = useState(true);

  // Persist / Hydrate
  useEffect(() => {
    const saved = loadState();
    if (saved) {
      setTeams(saved.teams);
      setCurrentIdx(saved.currentIdx);
      setHistory(saved.history);
      setStarted(saved.started);
      setWinnerId(saved.winnerId);
      setMode(saved.mode ?? "single");
      setValue("");
      setOptEliminateOn3Miss(saved.optEliminateOn3Miss ?? true);
      setOptResetTo25OnBust(saved.optResetTo25OnBust ?? true);
      setOptRequireExact50(saved.optRequireExact50 ?? true);
      setGameMode(saved.gameMode ?? "individual");
    }
  }, []);

  useEffect(() => {
    saveState({
      teams,
      currentIdx,
      history,
      started,
      winnerId,
      mode,
      optEliminateOn3Miss,
      optResetTo25OnBust,
      optRequireExact50,
      gameMode,
    });
  }, [teams, currentIdx, history, started, winnerId, mode, optEliminateOn3Miss, optResetTo25OnBust, optRequireExact50, gameMode]);

  const activeTeams = useMemo(() => teams.filter((t) => !t.eliminated), [teams]);
  const currentTeam = activeTeams[currentIdx] ?? null;

  // Utilities
  const nextActiveIndex = (idx: number) => {
    if (activeTeams.length === 0) return 0;
    return (idx + 1) % activeTeams.length;
  };

  const setTeam = (id: string, updater: (t: Team) => Team) => {
    setTeams((prev) => prev.map((t) => (t.id === id ? updater({ ...t }) : t)));
  };

  // Config helpers
  const addTeam = () => {
    if (gameMode === "team") {
      setTeams((prev) => [
        ...prev,
        { id: uid(), name: `Team ${String.fromCharCode(65 + prev.length)}`, members: [memberFromPreset("いない")], score: 0, misses: 0, eliminated: false },
      ]);
    } else {
      // individual: 1人=1チーム
      setTeams((prev) => [
        ...prev,
        { id: uid(), name: "", members: [memberFromPreset("いない")], score: 0, misses: 0, eliminated: false },
      ]);
    }
  };

  const removeTeam = (id: string) => {
    setTeams((prev) => prev.filter((t) => t.id !== id));
    setCurrentIdx(0);
  };

  const addMemberToTeam = (teamId: string) => {
    setTeam(teamId, (x) => ({ ...x, members: [...x.members, memberFromPreset("いない")] }));
  };

  const removeMemberFromTeam = (teamId: string, memberId: string) => {
    setTeam(teamId, (x) => ({ ...x, members: x.members.filter((m) => m.id !== memberId) }));
  };

  const resetGame = () => {
    setTeams((prev) => prev.map((t) => ({ ...t, score: 0, misses: 0, eliminated: false })));
    setCurrentIdx(0);
    setHistory([]);
    setStarted(false);
    setWinnerId(null);
    setValue("");
  };

  // Core Rules
  const applyTurn = (team: Team, delta: number, type: TurnRecord["type"]) => {
    const prev: TurnRecord = {
      teamId: team.id,
      delta,
      type,
      prevScore: team.score,
      prevMisses: team.misses,
      prevEliminated: team.eliminated,
    };

    let newScore = team.score;
    let newMisses = team.misses;
    let newEliminated = team.eliminated;

    if (type === "miss") {
      newMisses = team.misses + 1;
    } else {
      newMisses = 0; // 命中でミスカウントリセット
      newScore = team.score + delta;
      // バースト: 50超え
      if (newScore > 50) {
        if (optRequireExact50) {
          newScore = optResetTo25OnBust ? 25 : clamp(newScore, 0, 50);
        } else {
          newScore = Math.max(newScore, 50);
        }
      }
    }

    if (optEliminateOn3Miss && newMisses >= 3) newEliminated = true;

    setTeam(team.id, () => ({ ...team, score: newScore, misses: newMisses, eliminated: newEliminated }));
    setHistory((h) => [...h, prev]);

    const win = optRequireExact50 ? newScore === 50 : newScore >= 50;
    if (win) {
      setWinnerId(team.id);
      setStarted(true);
      return;
    }

    const afterTeams = teams.map((t) => (t.id === team.id ? { ...t, score: newScore, misses: newMisses, eliminated: newEliminated } : t));
    const survivors = afterTeams.filter((t) => !t.eliminated);
    if (survivors.length === 1 && teams.length > 1) {
      setWinnerId(survivors[0].id);
      setStarted(true);
      return;
    }

    setStarted(true);
    setCurrentIdx((idx) => nextActiveIndex(idx));
  };

  const handleSubmit = () => {
    if (!currentTeam || winnerId) return;
    if (mode === "single") {
      const v = Number(value);
      if (!Number.isFinite(v) || v < 1 || v > 12) return;
      applyTurn(currentTeam, v, "single");
    } else {
      const v = Number(value);
      if (!Number.isFinite(v) || v < 2 || v > 12) return; // 2本以上
      applyTurn(currentTeam, v, "multi");
    }
    setValue("");
  };

  const handleMiss = () => {
    if (!currentTeam || winnerId) return;
    applyTurn(currentTeam, 0, "miss");
  };

  const undo = () => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    const t = teams.find((x) => x.id === last.teamId);
    if (!t) return;
    setTeam(t.id, () => ({ ...t, score: last.prevScore, misses: last.prevMisses, eliminated: last.prevEliminated }));
    setHistory((h) => h.slice(0, -1));
    setWinnerId(null);
    const idxInActive = activeTeams.findIndex((x) => x.id === t.id);
    if (idxInActive >= 0) setCurrentIdx(idxInActive);
  };

  // Render
  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Mölkky Scoreboard</h1>
        <div className="flex items-center gap-2">
          <button onClick={undo} className="rounded-xl border px-3 py-2 text-sm shadow hover:shadow-md disabled:opacity-50" disabled={history.length === 0}>Undo</button>
          <button onClick={resetGame} className="rounded-xl border px-3 py-2 text-sm shadow hover:shadow-md">Reset</button>
        </div>
      </header>

      {/* Mode Selector */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-lg font-semibold">モード</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setGameMode("individual")}
            className={`rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md ${gameMode === "individual" ? "bg-gray-100" : ""}`}
          >
            個人戦
          </button>
          <button
            onClick={() => setGameMode("team")}
            className={`rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md ${gameMode === "team" ? "bg-gray-100" : ""}`}
          >
            チーム戦
          </button>
          <p className="ml-2 text-xs text-gray-500">※進行中でも変更できます（スコアは保持されます）。</p>
        </div>
      </section>

      {/* Teams Config */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{gameMode === "team" ? "チーム設定" : "参加者(個人戦)"}</h2>
          <div className="flex items-center gap-2">
            <button onClick={addTeam} className="rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md" disabled={teams.length >= 12}>
              + {gameMode === "team" ? "チーム追加" : "参加者追加"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {teams.map((t, i) => (
            <div key={t.id} className="rounded-xl border p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <input
                  className="min-w-0 flex-1 rounded-lg border px-3 py-2"
                  value={t.name}
                  onChange={(e) => setTeam(t.id, (x) => ({ ...x, name: e.target.value }))}
                  placeholder={gameMode === "team" ? `Team ${String.fromCharCode(65 + i)} 名称(任意)` : "(未入力=メンバー名で表示)"}
                />
                <button className="ml-2 rounded-lg border px-2 py-1 text-xs hover:bg-gray-50" onClick={() => removeTeam(t.id)} disabled={teams.length <= 2}>Remove</button>
              </div>

              {/* Members */}
              <div className="space-y-2">
                {t.members.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2">
                    <MemberPicker
                      value={m}
                      onChange={(next) => setTeam(t.id, (x) => ({ ...x, members: x.members.map(mm => mm.id === m.id ? next : mm) }))}
                    />
                    { (gameMode === "team" || t.members.length > 1) && (
                      <button className="rounded-lg border px-2 py-1 text-xs hover:bg-gray-50" onClick={() => removeMemberFromTeam(t.id, m.id)}>×</button>
                    )}
                  </div>
                ))}
                <div>
                  <button className="rounded-lg border px-2 py-1 text-xs hover:bg-gray-50" onClick={() => addMemberToTeam(t.id)}>
                    + メンバー追加
                  </button>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between">
                <div className="text-2xl font-bold tabular-nums">{t.score}</div>
                <div className="text-sm text-gray-600">
                  {t.eliminated ? (
                    <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs text-gray-600">ELIM</span>
                  ) : t.misses > 0 ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700">MISS×{t.misses}</span>
                  ) : (
                    <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-700">OK</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Options */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-lg font-semibold">Options (House Rules)</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={optEliminateOn3Miss} onChange={(e) => setOptEliminateOn3Miss(e.target.checked)} />
            3回連続ミスで失格
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={optResetTo25OnBust} onChange={(e) => setOptResetTo25OnBust(e.target.checked)} />
            50点超えは25点へ戻す
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={optRequireExact50} onChange={(e) => setOptRequireExact50(e.target.checked)} />
            勝利はピッタリ50点
          </label>
        </div>
      </section>

      {/* Turn Area */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Turn</h2>
          <div className="text-sm text-gray-600">
            {winnerId ? (
              <span>
                Winner: <strong>{autoTeamName(teams.find((t) => t.id === winnerId)! ) || "?"}</strong>
              </span>
            ) : currentTeam ? (
              <span>
                Now: <strong>{autoTeamName(currentTeam) || "?"}</strong>
              </span>
            ) : (
              <span>No active team</span>
            )}
          </div>
        </div>

        {!winnerId && currentTeam && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                className={`rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md ${mode === "single" ? "bg-gray-100" : ""}`}
                onClick={() => setMode("single")}
              >
                単独スキットル (1本=数字)
              </button>
              <button
                className={`rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md ${mode === "multi" ? "bg-gray-100" : ""}`}
                onClick={() => setMode("multi")}
              >
                複数スキットル (本数=点数)
              </button>
              <button className="ml-auto rounded-xl border px-3 py-1.5 text-sm shadow hover:shadow-md" onClick={handleMiss} title="1本も倒れなかった">ミス (0点)</button>
            </div>

            <div className="flex items-center gap-2">
              <input
                className="w-28 rounded-lg border px-3 py-2 text-right tabular-nums"
                placeholder={mode === "single" ? "1-12" : "2-12"}
                inputMode="numeric"
                value={value}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^0-9]/g, "");
                  setValue(v === "" ? "" : Number(v));
                }}
                onKeyDown={(e) => { if (e.key === "Enter") handleSubmit(); }}
              />
              <button onClick={handleSubmit} className="rounded-xl border px-4 py-2 font-medium shadow hover:shadow-md">送信</button>
            </div>

            <div>
              {mode === "single" ? (
                <>
                  <p className="mb-2 text-sm text-gray-600">素早く選ぶ: 倒した1本の数字</p>
                  <div className="grid grid-cols-6 gap-2">
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                      <button key={n} onClick={() => { setValue(n); handleSubmit(); }} className="rounded-xl border px-3 py-2 text-sm shadow hover:shadow-md active:scale-95">{n}</button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <p className="mb-2 text-sm text-gray-600">素早く選ぶ: 倒した本数</p>
                  <div className="grid grid-cols-6 gap-2">
                    {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => (
                      <button key={n} onClick={() => { setValue(n); handleSubmit(); }} className="rounded-xl border px-3 py-2 text-sm shadow hover:shadow-md active:scale-95">{n}</button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Score Table */}
      <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Scoreboard</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-y-2">
            <thead>
              <tr className="text-left text-sm text-gray-600">
                <th className="px-2">#</th>
                <th className="px-2">{gameMode === "team" ? "Team" : "Player"}</th>
                <th className="px-2">Members</th>
                <th className="px-2">Score</th>
                <th className="px-2">Miss</th>
                <th className="px-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((t, i) => {
                const isTurn = currentTeam && t.id === currentTeam.id && !winnerId;
                const displayName = autoTeamName(t) || (gameMode === "team" ? `Team ${String.fromCharCode(65 + i)}` : "?");
                return (
                  <tr key={t.id} className={"rounded-xl " + (isTurn ? "bg-gray-50" : "") }>
                    <td className="px-2 py-2 text-sm text-gray-500">{i + 1}</td>
                    <td className="px-2 py-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{displayName}</span>
                        {isTurn && <span className="rounded-full bg-black/80 px-2 py-0.5 text-xs text-white">NOW</span>}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-xs text-gray-700">{t.members.map(m => m.name || "?").filter(Boolean).join("・")}</td>
                    <td className="px-2 py-2 text-lg font-semibold tabular-nums">{t.score}</td>
                    <td className="px-2 py-2 tabular-nums">{t.misses}</td>
                    <td className="px-2 py-2 text-sm">{t.eliminated ? "ELIMINATED" : "Active"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Quick Rules */}
      <section className="mb-20 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-lg font-semibold">Quick Rules</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
          <li>1本だけ倒れた: そのスキットルの数字が点数</li>
          <li>2本以上倒れた: 倒れた本数が点数</li>
          <li>倒れたスキットルは倒れた場所に立て直す</li>
          <li>50点ピッタリで勝利(オプション変更可)。超えたら25点へ戻る(オプション可)</li>
          <li>3回連続ミスで失格(オプションで無効化可)</li>
        </ul>
      </section>

      <footer className="pb-16 text-center text-xs text-gray-500">
        Built for GitHub Pages · Mölkky Scoreboard · © {new Date().getFullYear()}
      </footer>
    </div>
  );
}

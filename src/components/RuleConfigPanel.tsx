import { DifficultyPreset, GameConfig, PRESET_SPECS } from '../game/rules';

interface RuleConfigPanelProps {
  config: GameConfig;
  onChange: (next: GameConfig) => void;
  disabled?: boolean;
}

const PRESETS: DifficultyPreset[] = ['easy', 'standard', 'hard'];

export function RuleConfigPanel({ config, onChange, disabled = false }: RuleConfigPanelProps) {
  return (
    <div className="rounded-3xl border border-white/10 bg-[#1B1B1F] p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">게임 규칙 설정</span>
        <span className="text-[11px] text-zinc-500">1라운드 시작 전 변경 가능</span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {PRESETS.map((key) => {
          const spec = PRESET_SPECS[key];
          const active = config.preset === key;
          return (
            <button
              key={key}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...config, preset: key })}
              className={`rounded-2xl border px-2.5 py-2.5 text-left transition ${
                active
                  ? 'border-[#C4B9FF] bg-[#C4B9FF]/15 text-white'
                  : 'border-white/10 bg-[#121214] text-zinc-400 hover:border-white/20'
              } disabled:opacity-50`}
            >
              <div className="flex items-center justify-between">
                <span className={`text-sm font-extrabold ${active ? 'text-[#C4B9FF]' : 'text-white'}`}>
                  {spec.label}
                </span>
              </div>
              <div className="mt-1 text-[11px] font-medium tabular-nums text-zinc-400">{spec.badge}</div>
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange({ ...config, totalSets: config.totalSets === 2 ? 1 : 2 })}
          className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#121214] px-3.5 py-2.5 text-xs transition hover:border-white/20 disabled:opacity-50"
        >
          <span className="font-semibold text-zinc-300">세트 수</span>
          <span className="rounded-lg bg-[#C4B9FF]/20 px-2 py-0.5 font-bold text-[#C4B9FF]">
            {config.totalSets === 2 ? '2세트 (기본)' : '1세트 (짧게)'}
          </span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange({ ...config, memoryMode: !config.memoryMode })}
          className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#121214] px-3.5 py-2.5 text-xs transition hover:border-white/20 disabled:opacity-50"
        >
          <span className="font-semibold text-zinc-300">기억력 모드</span>
          <span
            className={`rounded-lg px-2 py-0.5 font-bold ${
              config.memoryMode ? 'bg-[#C4B9FF] text-[#121214]' : 'bg-white/10 text-zinc-300'
            }`}
          >
            {config.memoryMode ? '기록 숨김' : '기록 보기'}
          </span>
        </button>
      </div>
    </div>
  );
}

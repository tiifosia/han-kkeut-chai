import { X } from 'lucide-react';

interface RulebookModalProps {
  onClose: () => void;
}

const ONE_DIFF_TABLE = [
  { pair: '1 · 2', pts: '+3' },
  { pair: '2 · 3', pts: '+5' },
  { pair: '3 · 4', pts: '+7' },
  { pair: '4 · 5', pts: '+9' },
  { pair: '5 · 6', pts: '+11' },
  { pair: '1 · 6', pts: '+7' },
];

export function RulebookModal({ onClose }: RulebookModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#16161A] p-5 pb-8 sm:rounded-3xl sm:p-6">
        <div className="sticky top-0 z-10 -mx-5 -mt-5 mb-4 flex items-center justify-between border-b border-white/10 bg-[#16161A]/95 px-5 py-4 backdrop-blur sm:-mx-6 sm:-mt-6 sm:px-6">
          <div>
            <span className="inline-block rounded-full bg-[#C4B9FF] px-2.5 py-0.5 text-[11px] font-bold text-[#121214]">
              2인용 숫자 수 싸움 · 룰북
            </span>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight text-white">한 끗 차이</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/10 p-2 text-zinc-300 hover:bg-white/20"
            aria-label="닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 text-sm leading-relaxed text-zinc-300">
          <div className="rounded-2xl border border-white/10 bg-[#1E1E24] p-4">
            <p className="text-base font-bold text-white">
              크게 내면 이긴다.
              <br />
              <span className="text-[#C4B9FF]">딱 하나만 크면, 진다.</span>
            </p>
            <p className="mt-2 text-xs text-zinc-400">
              1부터 6 중 하나를 몰래 골라 동시에 공개합니다. 큰 숫자가 점수를 가져가지만, 차이가 1이거나 1과 6이 만나면(한 끗 차이) 작은 숫자를 낸 쪽이 두 숫자의 합을 가져갑니다!
            </p>
          </div>

          <section>
            <h3 className="mb-2.5 text-sm font-bold text-white">세 가지 점수 규칙</h3>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#1B1B1F] p-3.5">
                <div className="flex items-center gap-2 font-extrabold tabular-nums">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-[#121214]">3</span>
                  <span className="text-xs text-zinc-500">vs</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-[#121214]">3</span>
                </div>
                <div className="text-right">
                  <div className="font-bold text-white">같은 숫자 · 0점</div>
                  <div className="text-xs text-zinc-400">둘 다 점수 없이 다음 라운드</div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#1B1B1F] p-3.5">
                <div className="flex items-center gap-2 font-extrabold tabular-nums">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2E2E32] text-white ring-1 ring-white/20">6</span>
                  <span className="text-xs text-zinc-500">vs</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-[#121214]">3</span>
                </div>
                <div className="text-right">
                  <div className="font-bold text-white">2 이상 차이</div>
                  <div className="text-xs text-zinc-400">큰 숫자가 자기 숫자만큼 (+6점)</div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-[#C4B9FF]/40 bg-[#C4B9FF]/15 p-3.5">
                <div className="flex items-center gap-2 font-extrabold tabular-nums">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-[#121214]">6</span>
                  <span className="text-xs text-zinc-400">vs</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#C4B9FF] text-[#121214]">5</span>
                </div>
                <div className="text-right">
                  <div className="font-bold text-[#C4B9FF]">딱 1 차이 · 1과 6 · 한 끗 차이!</div>
                  <div className="text-xs text-zinc-200">작은 숫자가 두 수의 합 (5 vs 6 +11점, 1 vs 6 +7점)</div>
                </div>
              </div>
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-bold text-white">한 끗 차이 점수표 (작은 수 승리)</h3>
            <div className="grid grid-cols-3 gap-1.5 text-center sm:grid-cols-6">
              {ONE_DIFF_TABLE.map((row) => (
                <div
                  key={row.pair}
                  className="rounded-xl border border-white/10 bg-[#1B1B1F] px-1.5 py-2"
                >
                  <div className="text-[11px] font-semibold text-zinc-400 tabular-nums">{row.pair}</div>
                  <div className="mt-1 inline-block rounded-md bg-[#C4B9FF] px-1.5 py-0.5 text-xs font-extrabold text-[#121214] tabular-nums">
                    {row.pts}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#1B1B1F] p-3.5">
              <div className="text-xs font-bold text-[#C4B9FF]">숫자는 한 번씩만</div>
              <div className="mt-1 font-bold text-white">5라운드 · 1개 숨김</div>
              <p className="mt-1 text-xs text-zinc-400">
                한 세트에서 1~6 중 5개만 사용하고, 1개는 끝까지 쓰지 않고 숨깁니다.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#1B1B1F] p-3.5">
              <div className="text-xs font-bold text-[#C4B9FF]">승리 조건 & 서든데스</div>
              <div className="mt-1 font-bold text-white">2세트 합산 · 동점 시 한 판 더</div>
              <p className="mt-1 text-xs text-zinc-400">
                세트가 바뀌면 1~6을 다시 모두 쓸 수 있습니다. 동점이면 숫자 제한 없이 한 판 더!
              </p>
            </div>
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#1B1B1F] p-4">
            <div className="text-xs font-bold text-zinc-400">수 싸움 포인트</div>
            <ul className="mt-2 space-y-1.5 text-xs text-zinc-300">
              <li>• <strong className="text-white">6은 5에게 털린다:</strong> 상대가 5를 들고 있으면 6이 위험합니다.</li>
              <li>• <strong className="text-white">1은 2를 잡는 함정:</strong> 상대가 무난히 2를 낼 타이밍을 노리세요.</li>
              <li>• <strong className="text-white">끝까지 숨길 수 정하기:</strong> 6을 버리면 안정적, 1을 버리면 공격적!</li>
            </ul>
          </section>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full rounded-2xl bg-[#C4B9FF] py-3.5 text-sm font-extrabold text-[#121214] transition active:scale-[0.98]"
        >
          이해했어요, 게임으로 돌아가기
        </button>
      </div>
    </div>
  );
}

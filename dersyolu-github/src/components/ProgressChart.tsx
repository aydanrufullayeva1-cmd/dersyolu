import type { HomeworkRecord, LessonRecord, StudentRecord } from '../types/domain.ts';

interface ProgressChartProps {
  student: StudentRecord;
  lessons: LessonRecord[];
  homework: HomeworkRecord[];
}

export function ProgressChart({ student, lessons, homework }: ProgressChartProps) {
  const studentLessons = lessons
    .filter((l) => l.studentId === student.id && l.attendance !== 'planned')
    .slice()
    .sort((a, b) => a.lessonDate.localeCompare(b.lessonDate));

  const studentHw = homework.filter((h) => h.studentId === student.id);
  const completedHw = studentHw.filter((h) => h.status === 'completed').length;
  const hwRate = studentHw.length > 0 ? Math.round((completedHw / studentHw.length) * 100) : 100;

  const presentLessons = studentLessons.filter(
    (l) => l.attendance === 'present' || l.attendance === 'late'
  ).length;
  const attendanceRate =
    studentLessons.length > 0 ? Math.round((presentLessons / studentLessons.length) * 100) : 100;

  // Build cumulative progress points ending at student.progressScore
  const totalDelta = studentLessons.reduce((acc, l) => acc + l.progressDelta, 0);
  const startScore = Math.max(20, Math.min(95, student.progressScore - totalDelta));
  const points: Array<{ label: string; score: number }> = [{ label: 'Başlanğıc', score: startScore }];
  let running = startScore;
  for (const l of studentLessons) {
    running = Math.min(100, Math.max(0, running + l.progressDelta));
    points.push({ label: l.lessonDate.slice(5), score: running });
  }
  if (points.length === 1) {
    points.push({ label: 'Cari', score: student.progressScore });
  } else {
    points[points.length - 1] = {
      ...points[points.length - 1],
      score: student.progressScore,
    };
  }

  const width = 420;
  const height = 140;
  const padX = 24;
  const padY = 18;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1 ? padX + usableW / 2 : padX + (idx / (points.length - 1)) * usableW;
    const y = padY + ((100 - pt.score) / 100) * usableH;
    return { ...pt, x, y };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath = `M ${coords[0].x.toFixed(1)},${height - padY} L ${coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' L ')} L ${coords[coords.length - 1].x.toFixed(1)},${height - padY} Z`;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">İrəliləyiş və davamiyyət xülasəsi</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {student.fullName} · {student.subject}
          </p>
        </div>
        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-xs text-slate-500">Ümumi səviyyə</div>
            <div className="text-lg font-bold text-blue-700 font-mono-num">
              {student.progressScore}%
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500">Davamiyyət</div>
            <div className="text-lg font-bold text-slate-900 font-mono-num">{attendanceRate}%</div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500">Tapşırıqlar</div>
            <div className="text-lg font-bold text-emerald-700 font-mono-num">{hwRate}%</div>
          </div>
        </div>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-36"
          role="img"
          aria-label={`${student.fullName} üçün irəliləyiş qrafiki: ${student.progressScore} faiz`}
        >
          {[25, 50, 75, 100].map((pct) => {
            const y = padY + ((100 - pct) / 100) * usableH;
            return (
              <g key={pct}>
                <line
                  x1={padX}
                  y1={y}
                  x2={width - padX}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <text x={2} y={y + 3} fontSize="9" fill="#64748B" className="font-mono-num">
                  {pct}
                </text>
              </g>
            );
          })}
          <path d={areaPath} fill="#1D4ED8" fillOpacity="0.08" />
          <polyline
            fill="none"
            stroke="#1D4ED8"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
          {coords.map((c, idx) => (
            <g key={`${c.label}-${idx}`}>
              <circle cx={c.x} cy={c.y} r="4" fill="#FFFFFF" stroke="#1D4ED8" strokeWidth="2.5" />
              <text
                x={c.x}
                y={height - 3}
                textAnchor="middle"
                fontSize="9"
                fill="#64748B"
                className="font-mono-num"
              >
                {c.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

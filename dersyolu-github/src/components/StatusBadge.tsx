import { AlertTriangle, CheckCircle2, Clock, CircleDot } from 'lucide-react';
import type { AttendanceStatus, HomeworkStatus, PaymentStatus } from '../types/domain.ts';
import {
  getAttendanceLabel,
  getHomeworkStatusLabel,
  getPaymentStatusLabel,
} from '../lib/formatters.ts';

export function PaymentStatusTag({ status }: { status: PaymentStatus }) {
  if (status === 'paid') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
        <span>{getPaymentStatusLabel(status)}</span>
      </span>
    );
  }
  if (status === 'upcoming') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap shrink-0">
        <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
        <span>{getPaymentStatusLabel(status)}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-rose-50 text-rose-800 border border-rose-200 whitespace-nowrap shrink-0">
      <AlertTriangle className="w-3.5 h-3.5 text-rose-700 shrink-0" aria-hidden="true" />
      <span>{getPaymentStatusLabel(status)}</span>
    </span>
  );
}

export function HomeworkStatusTag({ status }: { status: HomeworkStatus }) {
  if (status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
        <span>{getHomeworkStatusLabel(status)}</span>
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-blue-50 text-blue-800 border border-blue-200 whitespace-nowrap shrink-0">
        <CircleDot className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
        <span>{getHomeworkStatusLabel(status)}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap shrink-0">
      <Clock className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
      <span>{getHomeworkStatusLabel(status)}</span>
    </span>
  );
}

export function AttendanceTag({ status }: { status: AttendanceStatus }) {
  const styles: Record<AttendanceStatus, string> = {
    present: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    late: 'bg-amber-50 text-amber-800 border-amber-200',
    absent: 'bg-rose-50 text-rose-800 border-rose-200',
    planned: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md border whitespace-nowrap shrink-0 ${styles[status]}`}
    >
      <span>{getAttendanceLabel(status)}</span>
    </span>
  );
}

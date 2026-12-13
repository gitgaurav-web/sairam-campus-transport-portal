import React from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ShieldCheck,
  FileCheck,
  Ban,
  ArrowRight,
  HelpCircle,
  Car,
  Bus,
  Phone,
} from 'lucide-react';

export const HowItWorksPage: React.FC = () => {
  const steps = [
    {
      num: '01',
      title: 'Enter Trip Route & Date',
      desc: 'Select pickup, drop, date, timings, passengers, and trip purpose.',
      color: 'from-blue-900 to-blue-700',
    },
    {
      num: '02',
      title: 'Optional Food & Store',
      desc: 'Tick Food or Store only if needed. Unchecked departments receive nothing.',
      color: 'from-blue-800 to-indigo-700',
    },
    {
      num: '03',
      title: 'Transport Manager Allocation',
      desc: 'Transport Manager checks fleet & driver availability, assigns a vehicle, and forwards to Principal.',
      color: 'from-amber-600 to-amber-500',
    },
    {
      num: '04',
      title: 'Principal Approval & Gate Pass',
      desc: 'After Principal approval, Gate Pass PDFs & driver slips are sent automatically.',
      color: 'from-emerald-600 to-teal-600',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-16">
      <div className="text-center max-w-2xl mx-auto space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-xs font-semibold">
          <img
            src="/images/sairam-seal.png"
            alt="Sri Sairam College Seal"
            className="w-5 h-5 rounded-full bg-white p-0.5 object-contain"
          />
          <Car className="w-3.5 h-3.5" />
          <span>Sri Sairam College Institutional Fleet Regulations</span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white">
          How Vehicle Booking Works
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Simple 4-step campus transport approval and Gate Pass workflow.
        </p>
      </div>

      {/* Steps Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {steps.map((st) => (
          <div
            key={st.num}
            className="p-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs relative overflow-hidden"
          >
            <span className="text-4xl font-black text-slate-100 dark:text-slate-800 absolute top-4 right-6 pointer-events-none">
              {st.num}
            </span>
            <div className="space-y-3 relative z-10">
              <span className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-xs">
                {st.num}
              </span>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">{st.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {st.desc}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* Collegiate Fleet Security Guarantee Callout */}
      <div className="p-8 rounded-3xl bg-gradient-to-tr from-slate-900 to-slate-800 text-white space-y-6">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-8 h-8 text-emerald-400 shrink-0" />
          <div>
            <h3 className="text-xl font-bold">Collegiate Transport Security &amp; Compliance</h3>
            <p className="text-slate-400 text-xs mt-0.5">
              Mandatory standards governing Sri Sairam College of Engineering fleet operations.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-slate-300">
          <div className="space-y-1.5 p-4 rounded-2xl bg-slate-800/60 border border-slate-700/60">
            <strong className="text-white font-semibold block text-sm">Driver Duty Slip</strong>
            <p>
              Approved trips generate a 1-click WhatsApp duty slip for the assigned driver.
            </p>
          </div>
          <div className="space-y-1.5 p-4 rounded-2xl bg-slate-800/60 border border-slate-700/60">
            <strong className="text-white font-semibold block text-sm">Gate 1 QR Pass</strong>
            <p>
              Show the QR Gate Pass PDF at College Gate 1 before departure.
            </p>
          </div>
          <div className="space-y-1.5 p-4 rounded-2xl bg-slate-800/60 border border-slate-700/60">
            <strong className="text-white font-semibold block text-sm">GPS &amp; Speed Limit</strong>
            <p>
              All campus buses and vans follow RTO speed governor and GPS norms.
            </p>
          </div>
        </div>

        <div className="pt-2 text-center">
          <Link
            to="/book"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-blue-900 hover:bg-blue-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 text-white font-semibold text-xs shadow-md transition"
          >
            <span>Book a Vehicle</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </div>
  );
};

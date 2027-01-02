/**
 * @file frontend/src/features/Mortgage/ui.tsx
 * @description Interactive Canadian Mortgage Payoff Calculator dashboard tab.
 * Features live Actual balance anchoring, prepayment privilege status check,
 * on-screen home equity / sale proceeds calculator, remaining balance & P-vs-I charts,
 * and interactive 5-year term breakdown table.
 */

import { useState } from 'react';
import { Line, Bar } from 'react-chartjs-2';
import { useMortgage } from './api';
import { simulateCanadianMortgage } from '../../../../shared/features/Mortgage/index';
import type { MortgageTermOverride } from '../../../../shared/types/Mortgage';

interface ProjectedTermDraft {
  rateInput?: string;
  extraInput?: string;
}

export interface MortgageDashboardProps {
  lastSyncTime: string | null;
}

function formatMonthYear(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m) return isoDate;
  return new Date(y, m - 1, d || 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function formatDurationMonths(months: number): string {
  const safe = Math.max(0, Math.round(months));
  const yrs = Math.floor(safe / 12);
  const mos = safe % 12;
  if (yrs === 0) return `${mos} mo${mos === 1 ? '' : 's'}`;
  if (mos === 0) return `${yrs} yr${yrs === 1 ? '' : 's'}`;
  return `${yrs} yr${yrs === 1 ? '' : 's'}, ${mos} mo${mos === 1 ? '' : 's'}`;
}

function formatCurrency(val: number, decimals = 2): string {
  const sign = val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

export function MortgageDashboard({ lastSyncTime }: MortgageDashboardProps) {
  const { data, loading, error } = useMortgage(lastSyncTime);

  const [termDrafts, setTermDrafts] = useState<Record<number, ProjectedTermDraft>>({});
  const [saleValueInput, setSaleValueInput] = useState<string | null>(null);
  const [sellingCostPctInput, setSellingCostPctInput] = useState<string>('0');

  if (loading) return <div style={{ color: 'var(--color-text-secondary)' }}>Loading mortgage calculator...</div>;
  if (error) return <div style={{ color: 'var(--color-danger)' }}>Error loading mortgage data: {error}</div>;
  if (!data || !data.hasMortgage || !data.config) return null;

  const { config, accountFound, currentBalance } = data;

  const termOverrides: Record<number, MortgageTermOverride> = {};
  for (const [termKey, draft] of Object.entries(termDrafts)) {
    const termNum = Number(termKey);
    const override: MortgageTermOverride = {};
    if (draft.rateInput !== undefined && draft.rateInput.trim() !== '') {
      const parsedRate = Number(draft.rateInput);
      if (Number.isFinite(parsedRate) && parsedRate >= 0) {
        override.ratePct = parsedRate;
      }
    }
    if (draft.extraInput !== undefined) {
      if (draft.extraInput.trim() === '') {
        override.extraMonthly = 0;
      } else {
        const parsedExtra = Number(draft.extraInput);
        if (Number.isFinite(parsedExtra) && parsedExtra >= 0) {
          override.extraMonthly = parsedExtra;
        }
      }
    }
    if (override.ratePct !== undefined || override.extraMonthly !== undefined) {
      termOverrides[termNum] = override;
    }
  }

  const updateTermDraft = (termNumber: number, field: keyof ProjectedTermDraft, value: string | undefined) => {
    setTermDrafts(prev => {
      const existing = prev[termNumber] ?? {};
      const nextDraft: ProjectedTermDraft = { ...existing };
      if (value === undefined) {
        delete nextDraft[field];
      } else {
        nextDraft[field] = value;
      }
      const next = { ...prev };
      if (nextDraft.rateInput === undefined && nextDraft.extraInput === undefined) {
        delete next[termNumber];
      } else {
        next[termNumber] = nextDraft;
      }
      return next;
    });
  };

  const hasTermOverrides = Object.keys(termDrafts).length > 0;

  const sim = simulateCanadianMortgage(config, accountFound ? currentBalance : null, {
    termOverrides,
  });

  const totalPrincipalPaid = sim.termSummaries.reduce((sum, term) => sum + term.principalPaid, 0);

  // Home equity / sale proceeds calculator
  const effectiveSaleStr =
    saleValueInput !== null ? saleValueInput : config.purchasePrice ? String(config.purchasePrice) : '';
  const parsedSaleValue = Number(effectiveSaleStr.replace(/[^0-9.]/g, ''));
  const hasSaleValue = effectiveSaleStr.trim().length > 0 && Number.isFinite(parsedSaleValue) && parsedSaleValue > 0;
  const sellingCostPct = Math.max(0, Number(sellingCostPctInput) || 0);
  const sellingCosts = hasSaleValue ? parsedSaleValue * (sellingCostPct / 100) : 0;
  const equityBuilt = hasSaleValue ? parsedSaleValue - sim.currentBalance : 0;
  const equityPct = hasSaleValue ? Math.min(Math.max((equityBuilt / parsedSaleValue) * 100, 0), 100) : 0;
  const owedPct = hasSaleValue ? (sim.currentBalance / parsedSaleValue) * 100 : 0;
  const netCashBack = hasSaleValue ? parsedSaleValue - sellingCosts - sim.currentBalance : 0;

  // Current payment P vs I split
  const splitTotal = Math.max(sim.currentMonthlyPrincipal + sim.currentMonthlyInterest, 1);
  const principalSplitPct = (sim.currentMonthlyPrincipal / splitTotal) * 100;
  const interestSplitPct = (sim.currentMonthlyInterest / splitTotal) * 100;

  // Prepayment badge styling
  const prepaymentColor =
    sim.prepaymentStatus === 'on-track'
      ? 'var(--color-success)'
      : sim.prepaymentStatus === 'above-limit'
        ? 'var(--color-danger)'
        : 'var(--color-warning)';
  const prepaymentBg =
    sim.prepaymentStatus === 'on-track'
      ? 'var(--color-success-bg)'
      : sim.prepaymentStatus === 'above-limit'
        ? 'var(--color-danger-bg)'
        : 'var(--color-warning-bg)';
  const prepaymentBorder =
    sim.prepaymentStatus === 'on-track'
      ? 'var(--color-success-border)'
      : sim.prepaymentStatus === 'above-limit'
        ? 'var(--color-danger-border)'
        : 'var(--color-warning-border)';
  const prepaymentLabel =
    sim.prepaymentStatus === 'on-track'
      ? `On Track — Yes (${sim.actualPrepaymentPct.toFixed(1)}% / ${sim.prepaymentPrivilegePct}%)`
      : sim.prepaymentStatus === 'above-limit'
        ? `Above Limit (${sim.actualPrepaymentPct.toFixed(1)}% / ${sim.prepaymentPrivilegePct}%)`
        : `Below Target (${sim.actualPrepaymentPct.toFixed(1)}% / ${sim.prepaymentPrivilegePct}%)`;

  // Chart 1: Remaining Balance (Baseline vs Accelerated)
  const balanceChartData = {
    labels: sim.yearlyBreakdown.map(y => String(y.year)),
    datasets: [
      {
        label: 'Minimum Only (25-yr Baseline)',
        data: sim.yearlyBreakdown.map(y => y.baselineBalance),
        borderColor: '#f43f5e',
        backgroundColor: 'rgba(244, 63, 94, 0.08)',
        borderDash: [6, 4],
        borderWidth: 2,
        tension: 0.15,
        pointRadius: 2,
      },
      {
        label: 'Your Accelerated Path',
        data: sim.yearlyBreakdown.map(y => y.acceleratedBalance),
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.12)',
        fill: true,
        borderWidth: 3,
        tension: 0.15,
        pointRadius: 3,
      },
    ],
  };

  // Chart 2: Annual Principal vs Interest Paid (Stacked Bar)
  const pviChartData = {
    labels: sim.yearlyBreakdown.map(y => String(y.year)),
    datasets: [
      {
        label: 'Principal Paid',
        data: sim.yearlyBreakdown.map(y => y.principalPaid),
        backgroundColor: 'rgba(16, 185, 129, 0.85)',
        borderRadius: 3,
      },
      {
        label: 'Interest Paid',
        data: sim.yearlyBreakdown.map(y => y.interestPaid),
        backgroundColor: 'rgba(244, 63, 94, 0.78)',
        borderRadius: 3,
      },
    ],
  };

  return (
    <>
      {/* 1. Mortgage Overview & Prepayment Status */}
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, fontSize: '1.35rem', marginBottom: '1rem' }}>
        Mortgage Overview
      </h2>
      {!accountFound && (
        <div
          className="card"
          style={{
            marginBottom: '1.25rem',
            borderColor: 'var(--color-warning-border)',
            background: 'var(--color-warning-bg)',
            padding: '0.9rem 1.25rem',
            color: 'var(--color-warning)',
            fontSize: '0.85rem',
          }}
        >
          Account &ldquo;{config.accountName}&rdquo; was not found in Actual Budget — showing simulated balance instead.
        </div>
      )}

      <div className="grid-cols-4">
        <div className="card metric-card">
          <span className="metric-label">Current Balance</span>
          <span className="metric-value">{formatCurrency(sim.currentBalance)}</span>
          <span className="metric-delta delta-success">
            {formatCurrency(sim.principalPaidSoFar, 0)} paid off of {formatCurrency(config.originalPrincipal, 0)}
          </span>
        </div>

        <div className="card metric-card" style={{ background: 'var(--color-success-bg)', borderColor: 'var(--color-success-border)' }}>
          <span className="metric-label" style={{ color: 'var(--color-success)' }}>Mortgage-Free Date</span>
          <span className="metric-value" style={{ color: 'var(--color-success)' }}>
            {formatMonthYear(sim.acceleratedPayoffDate)}
          </span>
          <span className="metric-delta delta-success">
            {sim.monthsSaved > 0
              ? `${formatDurationMonths(sim.monthsSaved)} ahead of baseline (${formatMonthYear(sim.baselinePayoffDate)})`
              : `Baseline: ${formatMonthYear(sim.baselinePayoffDate)}`}
          </span>
        </div>

        <div className="card metric-card">
          <span className="metric-label">Total Interest Saved</span>
          <span className="metric-value" style={{ color: 'var(--color-success)' }}>
            {formatCurrency(sim.totalInterestSaved, 0)}
          </span>
          <span className="metric-delta" style={{ color: 'var(--color-text-secondary)' }}>
            {formatCurrency(sim.acceleratedTotalInterest, 0)} vs {formatCurrency(sim.baselineTotalInterest, 0)} baseline
          </span>
        </div>

        <div className="card metric-card" style={{ background: prepaymentBg, borderColor: prepaymentBorder }}>
          <span className="metric-label" style={{ color: prepaymentColor }}>
            Prepayment Privilege ({sim.prepaymentPrivilegePct}%)
          </span>
          <span className="metric-value" style={{ fontSize: '1.15rem', color: prepaymentColor }}>
            {prepaymentLabel}
          </span>
          <span className="metric-delta" style={{ color: 'var(--color-text-secondary)' }}>
            {formatCurrency(sim.currentExtraMonthly)}/mo extra on {formatCurrency(sim.currentMinPayment)}/mo min
          </span>
        </div>
      </div>

      {/* 2. Home Equity & Sale Proceeds Calculator */}
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, fontSize: '1.35rem', marginBottom: '1rem' }}>
        Home Equity & Sale Proceeds
      </h2>
      <div className="card" style={{ marginBottom: '2rem' }}>
        <div className="grid-cols-2" style={{ marginBottom: '1.25rem' }}>
          <div>
            <label className="metric-label" style={{ marginBottom: '0.35rem' }}>
              Estimated Sale Value ($)
            </label>
            <input
              type="text"
              className="metric-input"
              placeholder="e.g. 650000"
              value={effectiveSaleStr}
              onChange={e => setSaleValueInput(e.target.value)}
              style={{ marginTop: 0, fontSize: '1rem', padding: '0.6rem 0.85rem' }}
            />
          </div>
          <div>
            <label className="metric-label" style={{ marginBottom: '0.35rem' }}>
              Selling Costs % (optional, e.g. realtor/legal)
            </label>
            <input
              type="number"
              min="0"
              max="15"
              step="0.5"
              className="metric-input"
              placeholder="0"
              value={sellingCostPctInput}
              onChange={e => setSellingCostPctInput(e.target.value)}
              style={{ marginTop: 0, fontSize: '1rem', padding: '0.6rem 0.85rem' }}
            />
          </div>
        </div>

        {hasSaleValue ? (
          <>
            <div className="grid-cols-3" style={{ marginBottom: '1.25rem' }}>
              <div className="card metric-card" style={{ background: 'rgba(255,255,255,0.02)' }}>
                <span className="metric-label">Home Equity Built</span>
                <span className="metric-value" style={{ color: equityBuilt >= 0 ? 'var(--color-success)' : 'var(--color-danger)' }}>
                  {formatCurrency(equityBuilt, 0)}
                </span>
                <span className={`metric-delta ${equityBuilt >= 0 ? 'delta-success' : 'delta-danger'}`}>
                  {equityPct.toFixed(1)}% of home value
                </span>
              </div>

              <div
                className="card metric-card"
                style={{
                  background: netCashBack >= 0 ? 'var(--color-success-bg)' : 'var(--color-danger-bg)',
                  borderColor: netCashBack >= 0 ? 'var(--color-success-border)' : 'var(--color-danger-border)',
                }}
              >
                <span className="metric-label" style={{ color: netCashBack >= 0 ? 'var(--color-success)' : 'var(--color-danger)' }}>
                  Cash Back If Sold Today
                </span>
                <span className="metric-value" style={{ color: netCashBack >= 0 ? 'var(--color-success)' : 'var(--color-danger)' }}>
                  {formatCurrency(netCashBack, 0)}
                </span>
                <span className="metric-delta" style={{ color: 'var(--color-text-secondary)' }}>
                  After paying off {formatCurrency(sim.currentBalance, 0)}
                  {sellingCosts > 0 ? ` & ${formatCurrency(sellingCosts, 0)} costs` : ''}
                </span>
              </div>

              <div className="card metric-card" style={{ background: 'rgba(255,255,255,0.02)' }}>
                <span className="metric-label">Remaining Balance vs Value</span>
                <span className="metric-value" style={{ color: 'var(--color-danger)' }}>
                  {formatCurrency(sim.currentBalance, 0)}
                </span>
                <span className="metric-delta" style={{ color: 'var(--color-text-secondary)' }}>
                  {owedPct.toFixed(1)}% of value
                </span>
              </div>
            </div>

            <div className="progress-bar-wrapper" style={{ marginBottom: 0 }}>
              <div className="progress-bar-header">
                <span style={{ color: 'var(--color-success)' }}>Equity: {equityPct.toFixed(1)}%</span>
                <span style={{ color: 'var(--color-text-secondary)' }}>Owed: {Math.max(0, 100 - equityPct).toFixed(1)}%</span>
              </div>
              <div className="progress-bar-track" style={{ borderColor: 'var(--color-success-border)', backgroundColor: 'rgba(244, 63, 94, 0.15)' }}>
                <div className="progress-bar-fill" style={{ width: `${equityPct}%`, backgroundColor: 'var(--color-success)' }}>
                  {equityPct > 12 && <span className="progress-bar-amount">{formatCurrency(Math.max(0, equityBuilt), 0)}</span>}
                </div>
              </div>
            </div>
          </>
        ) : (
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.88rem' }}>
            Enter an estimated sale value above to calculate equity built and how much cash you&apos;d walk away with if you sold today.
          </p>
        )}
      </div>

      {/* 4. Current Payment Split & Visual Charts */}
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, fontSize: '1.35rem', marginBottom: '1rem' }}>
        Principal vs Interest
      </h2>
      <div className="card" style={{ marginBottom: '2rem' }}>
        <div className="progress-bar-wrapper" style={{ marginBottom: 0 }}>
          <div className="progress-bar-header">
            <span style={{ color: 'var(--color-success)' }}>
              Principal: {formatCurrency(sim.currentMonthlyPrincipal)}/mo ({principalSplitPct.toFixed(1)}%)
            </span>
            <span style={{ color: 'var(--color-danger)' }}>
              Interest: {formatCurrency(sim.currentMonthlyInterest)}/mo ({interestSplitPct.toFixed(1)}%)
            </span>
          </div>
          <div className="progress-bar-track" style={{ display: 'flex', height: '28px' }}>
            <div
              style={{
                width: `${principalSplitPct}%`,
                backgroundColor: 'var(--color-success)',
                display: 'flex',
                alignItems: 'center',
                paddingLeft: '10px',
                fontSize: '0.78rem',
                fontWeight: 700,
                color: 'white',
              }}
            >
              {principalSplitPct > 15 ? formatCurrency(sim.currentMonthlyPrincipal, 0) : ''}
            </div>
            <div
              style={{
                width: `${interestSplitPct}%`,
                backgroundColor: 'var(--color-danger)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                paddingRight: '10px',
                fontSize: '0.78rem',
                fontWeight: 700,
                color: 'white',
              }}
            >
              {interestSplitPct > 15 ? formatCurrency(sim.currentMonthlyInterest, 0) : ''}
            </div>
          </div>
          <p style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)', marginTop: '0.5rem' }}>
            Term {sim.currentTermNumber} at {sim.currentTermRatePct.toFixed(2)}% (Canadian semi-annual compounding) · Total payment: {formatCurrency(sim.currentTotalPayment)}/mo
          </p>
        </div>
      </div>

      <div className="grid-cols-2" style={{ marginBottom: '2rem' }}>
        <div className="card" style={{ height: '380px', position: 'relative' }}>
          <h3 style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.75rem', fontWeight: 700 }}>
            Remaining Balance Curve
          </h3>
          <div style={{ height: '310px', position: 'relative' }}>
            <Line
              data={balanceChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'bottom', labels: { color: '#cbd5e1' } },
                  tooltip: {
                    callbacks: {
                      label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.raw as number, 0)}`,
                    },
                  },
                },
                scales: {
                  x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#cbd5e1' } },
                  y: {
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    ticks: { color: '#cbd5e1', callback: val => `$${Number(val).toLocaleString()}` },
                  },
                },
              }}
            />
          </div>
        </div>

        <div className="card" style={{ height: '380px', position: 'relative' }}>
          <h3 style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.75rem', fontWeight: 700 }}>
            Annual Principal vs Interest
          </h3>
          <div style={{ height: '310px', position: 'relative' }}>
            <Bar
              data={pviChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'bottom', labels: { color: '#cbd5e1' } },
                  tooltip: {
                    callbacks: {
                      label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.raw as number, 0)}`,
                    },
                  },
                },
                scales: {
                  x: { stacked: true, grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#cbd5e1' } },
                  y: {
                    stacked: true,
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    ticks: { color: '#cbd5e1', callback: val => `$${Number(val).toLocaleString()}` },
                  },
                },
              }}
            />
          </div>
        </div>
      </div>

      {/* 5. Term-by-Term Breakdown */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}
      >
        <div>
          <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, fontSize: '1.35rem', marginBottom: '0.15rem' }}>
            {config.termYears}-Year Term Breakdown
          </h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
            Edit Rate or Extra / mo on projected terms to model custom renewal scenarios.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <div className="loan-end-pill">
            <span>Actual Loan End:</span>
            <strong>{formatMonthYear(sim.acceleratedPayoffDate)}</strong>
            <span style={{ color: sim.monthsSaved > 0 ? 'var(--color-success)' : 'var(--color-text-secondary)', fontWeight: 600 }}>
              {sim.monthsSaved > 0 ? `(${formatDurationMonths(sim.monthsSaved)} early)` : '(Full amortization)'}
            </span>
          </div>
          {hasTermOverrides && (
            <button type="button" className="table-reset-btn" onClick={() => setTermDrafts({})}>
              Reset Overrides
            </button>
          )}
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: '2rem' }}>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Term</th>
                <th>Dates</th>
                <th style={{ textAlign: 'right' }}>Rate</th>
                <th style={{ textAlign: 'right' }}>Min / mo</th>
                <th style={{ textAlign: 'right' }}>Extra / mo</th>
                <th style={{ textAlign: 'right' }}>Total / mo</th>
                <th style={{ textAlign: 'right' }}>Principal Paid</th>
                <th style={{ textAlign: 'right' }}>Interest Paid</th>
                <th style={{ textAlign: 'right' }}>Ending Balance</th>
              </tr>
            </thead>
            <tbody>
              {sim.termSummaries.map(term => {
                const draft = termDrafts[term.termNumber];
                const rateDisplayValue =
                  draft?.rateInput !== undefined ? draft.rateInput : term.ratePct.toFixed(2);
                const extraDisplayValue =
                  draft?.extraInput !== undefined
                    ? draft.extraInput
                    : term.extraMonthly > 0
                      ? term.extraMonthly.toFixed(2)
                      : '0';
                const extraPctOfMin = term.minPayment > 0 ? (term.extraMonthly / term.minPayment) * 100 : 0;
                const privilegeAmount = term.minPayment * (config.prepaymentPrivilegePct / 100);
                const isOverPrivilege = extraPctOfMin > config.prepaymentPrivilegePct + 0.5;
                const showTopUpShortcut = Math.abs(term.extraMonthly - privilegeAmount) > 0.5;

                return (
                  <tr key={term.termNumber}>
                    <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                      Term {term.termNumber}{' '}
                      {term.isCurrent && (
                        <span style={{ fontSize: '0.7rem', padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'var(--color-success-bg)', color: 'var(--color-success)', marginLeft: '0.25rem' }}>
                          Current
                        </span>
                      )}
                      {term.isProjected && (
                        <span style={{ fontSize: '0.7rem', padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'rgba(129, 140, 248, 0.15)', color: 'var(--color-primary)', marginLeft: '0.25rem' }}>
                          Projected
                        </span>
                      )}
                    </td>
                    <td style={{ color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>
                      {formatMonthYear(term.startDate)} – {formatMonthYear(term.endDate)}
                      {term.paidOffInTerm && (
                        <span
                          style={{
                            fontSize: '0.7rem',
                            padding: '0.15rem 0.45rem',
                            borderRadius: '4px',
                            background: 'var(--color-success-bg)',
                            color: 'var(--color-success)',
                            border: '1px solid var(--color-success-border)',
                            marginLeft: '0.45rem',
                            fontWeight: 600,
                          }}
                        >
                          Paid Off
                          {term.monthsPaid < config.termYears * 12 ? ` (${term.monthsPaid} mos)` : ''}
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {term.isProjected ? (
                        <div className="table-inline-input-group">
                          <input
                            type="number"
                            className="table-inline-input"
                            style={{ width: '58px' }}
                            step="0.05"
                            min="0"
                            max="20"
                            aria-label={`Term ${term.termNumber} interest rate percentage`}
                            value={rateDisplayValue}
                            onChange={e => updateTermDraft(term.termNumber, 'rateInput', e.target.value)}
                            onBlur={e => {
                              if (e.target.value.trim() === '') {
                                updateTermDraft(term.termNumber, 'rateInput', undefined);
                              }
                            }}
                          />
                          <span className="table-inline-affix">%</span>
                        </div>
                      ) : (
                        `${term.ratePct.toFixed(2)}%`
                      )}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{formatCurrency(term.minPayment)}</td>
                    <td
                      style={{
                        textAlign: 'right',
                        color: term.extraMonthly > 0 ? 'var(--color-success)' : 'var(--color-text-secondary)',
                      }}
                    >
                      {term.isProjected ? (
                        <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.2rem' }}>
                          <div className="table-inline-input-group">
                            <span className="table-inline-affix">$</span>
                            <input
                              type="number"
                              className="table-inline-input"
                              style={{ width: '78px' }}
                              step="25"
                              min="0"
                              aria-label={`Term ${term.termNumber} extra monthly payment`}
                              value={extraDisplayValue}
                              onChange={e => updateTermDraft(term.termNumber, 'extraInput', e.target.value)}
                              onBlur={e => {
                                if (e.target.value.trim() === '') {
                                  updateTermDraft(term.termNumber, 'extraInput', '0');
                                }
                              }}
                            />
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.7rem' }}>
                            <span style={{ color: isOverPrivilege ? 'var(--color-warning)' : 'var(--color-text-muted)' }}>
                              {extraPctOfMin.toFixed(1)}% of min
                            </span>
                            {term.extraMonthly > 0 && (
                              <button
                                type="button"
                                className="table-mini-btn"
                                onClick={() => updateTermDraft(term.termNumber, 'extraInput', '0')}
                              >
                                $0
                              </button>
                            )}
                            {showTopUpShortcut && (
                              <button
                                type="button"
                                className="table-mini-btn"
                                onClick={() =>
                                  updateTermDraft(term.termNumber, 'extraInput', privilegeAmount.toFixed(2))
                                }
                              >
                                +{config.prepaymentPrivilegePct}%
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        formatCurrency(term.extraMonthly)
                      )}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {formatCurrency(term.totalPayment)}
                    </td>
                    <td style={{ textAlign: 'right', color: 'var(--color-success)', whiteSpace: 'nowrap' }}>
                      {formatCurrency(term.principalPaid, 0)}
                    </td>
                    <td style={{ textAlign: 'right', color: 'var(--color-danger)', whiteSpace: 'nowrap' }}>
                      {formatCurrency(term.interestPaid, 0)}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {formatCurrency(term.endingBalance, 0)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Loan Total</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <span style={{ fontWeight: 600 }}>Actual End: {formatMonthYear(sim.acceleratedPayoffDate)}</span>
                  {sim.monthsSaved > 0 && (
                    <span style={{ color: 'var(--color-success)', marginLeft: '0.45rem', fontSize: '0.78rem', fontWeight: 600 }}>
                      {formatDurationMonths(sim.monthsSaved)} saved
                    </span>
                  )}
                </td>
                <td colSpan={4} style={{ textAlign: 'right', color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>
                  Interest Saved:{' '}
                  <span style={{ color: 'var(--color-success)', fontWeight: 700 }}>
                    {formatCurrency(sim.totalInterestSaved, 0)}
                  </span>
                </td>
                <td style={{ textAlign: 'right', color: 'var(--color-success)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {formatCurrency(totalPrincipalPaid, 0)}
                </td>
                <td style={{ textAlign: 'right', color: 'var(--color-danger)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {formatCurrency(sim.acceleratedTotalInterest, 0)}
                </td>
                <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>$0</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </>
  );
}

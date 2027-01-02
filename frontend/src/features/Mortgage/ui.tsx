/**
 * @file frontend/src/features/Mortgage/ui.tsx
 * @description Interactive Canadian Mortgage Payoff Calculator dashboard tab.
 * Features live Actual balance anchoring, prepayment privilege status check, next-renewal
 * rate & 20% top-up simulator, on-screen home equity / sale proceeds calculator,
 * remaining balance & P-vs-I charts, and 5-year term breakdown table.
 */

import { useState } from 'react';
import { Line, Bar } from 'react-chartjs-2';
import { useMortgage } from './api';
import { simulateCanadianMortgage } from '../../../../shared/features/Mortgage/index';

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
  return `$${val.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

export function MortgageDashboard({ lastSyncTime }: MortgageDashboardProps) {
  const { data, loading, error } = useMortgage(lastSyncTime);

  const [renewalRateOverride, setRenewalRateOverride] = useState<number | null>(null);
  const [renewalTopUpOverride, setRenewalTopUpOverride] = useState<number | null>(null);
  const [saleValueInput, setSaleValueInput] = useState<string | null>(null);
  const [sellingCostPctInput, setSellingCostPctInput] = useState<string>('0');

  if (loading) return <div style={{ color: 'var(--color-text-secondary)' }}>Loading mortgage calculator...</div>;
  if (error) return <div style={{ color: 'var(--color-danger)' }}>Error loading mortgage data: {error}</div>;
  if (!data || !data.hasMortgage || !data.config) return null;

  const { config, accountFound, currentBalance } = data;
  const renewalRatePct = renewalRateOverride ?? config.defaultRenewalRatePct;
  const renewalTopUpPct = renewalTopUpOverride ?? config.prepaymentPrivilegePct;

  const sim = simulateCanadianMortgage(config, accountFound ? currentBalance : null, {
    renewalRatePct,
    renewalTopUpPct,
  });

  // Home equity / sale proceeds calculator
  const effectiveSaleStr =
    saleValueInput !== null ? saleValueInput : config.purchasePrice ? String(config.purchasePrice) : '';
  const parsedSaleValue = Number(effectiveSaleStr.replace(/[^0-9.]/g, ''));
  const hasSaleValue = effectiveSaleStr.trim().length > 0 && Number.isFinite(parsedSaleValue) && parsedSaleValue > 0;
  const sellingCostPct = Math.max(0, Number(sellingCostPctInput) || 0);
  const sellingCosts = hasSaleValue ? parsedSaleValue * (sellingCostPct / 100) : 0;
  const equityBuilt = hasSaleValue ? parsedSaleValue - sim.currentBalance : 0;
  const equityPct = hasSaleValue ? Math.min(Math.max((equityBuilt / parsedSaleValue) * 100, 0), 100) : 0;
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

      {/* 2. Next Renewal Simulator */}
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, fontSize: '1.35rem', marginBottom: '1rem' }}>
        Next Renewal Simulator
      </h2>
      <div className="card" style={{ marginBottom: '2rem' }}>
        <div className="grid-cols-2" style={{ marginBottom: '1.5rem' }}>
          <div className="slider-group" style={{ marginBottom: 0 }}>
            <div className="slider-header">
              <span>Sample Renewal Interest Rate (Semi-Annual Compounding)</span>
              <span className="slider-value">{renewalRatePct.toFixed(2)}%</span>
            </div>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
              <input
                type="range"
                min="1"
                max="10"
                step="0.05"
                value={renewalRatePct}
                onChange={e => setRenewalRateOverride(Number(e.target.value))}
                style={{ flex: 1 }}
              />
              <input
                type="number"
                className="metric-input"
                step="0.05"
                min="0"
                max="15"
                value={renewalRatePct}
                onChange={e => setRenewalRateOverride(Math.max(0, Number(e.target.value) || 0))}
                style={{ width: '90px', marginTop: 0, textAlign: 'right' }}
              />
            </div>
          </div>

          <div className="slider-group" style={{ marginBottom: 0 }}>
            <div className="slider-header">
              <span>Renewal Monthly Top-Up %</span>
              <span className="slider-value">+{renewalTopUpPct}%</span>
            </div>
            <input
              type="range"
              min="0"
              max={Math.max(config.prepaymentPrivilegePct, 25)}
              step="1"
              value={renewalTopUpPct}
              onChange={e => setRenewalTopUpOverride(Number(e.target.value))}
            />
            <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
              Your lender allows up to +{config.prepaymentPrivilegePct}% payment top-up
            </span>
          </div>
        </div>

        <div className="grid-cols-4" style={{ marginBottom: 0 }}>
          <div className="card metric-card" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <span className="metric-label">Next Renewal</span>
            <span className="metric-value" style={{ fontSize: '1.35rem' }}>
              {sim.nextRenewalDate ? formatMonthYear(sim.nextRenewalDate) : 'Paid Off!'}
            </span>
            <span className="metric-delta" style={{ color: 'var(--color-text-secondary)' }}>
              {sim.nextRenewalDate
                ? `${formatDurationMonths(sim.monthsUntilRenewal)} away · ${formatDurationMonths(sim.remainingAmortizationMonthsAtRenewal)} left`
                : 'No renewal needed'}
            </span>
          </div>

          <div className="card metric-card" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <span className="metric-label">Balance at Renewal</span>
            <span className="metric-value" style={{ fontSize: '1.35rem' }}>
              {formatCurrency(sim.projectedBalanceAtRenewal)}
            </span>
          </div>

          <div className="card metric-card" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <span className="metric-label">Renewal Min Payment</span>
            <span className="metric-value" style={{ fontSize: '1.35rem' }}>
              {formatCurrency(sim.renewalMinPayment)}
            </span>
            <span className="metric-delta" style={{ color: 'var(--color-text-secondary)' }}>
              at {renewalRatePct.toFixed(2)}% (Canadian fixed)
            </span>
          </div>

          <div className="card metric-card" style={{ background: 'var(--color-success-bg)', borderColor: 'var(--color-success-border)' }}>
            <span className="metric-label" style={{ color: 'var(--color-success)' }}>
              With +{renewalTopUpPct}% Top-Up
            </span>
            <span className="metric-value" style={{ fontSize: '1.35rem', color: 'var(--color-success)' }}>
              {formatCurrency(sim.renewalTotalPayment)}
            </span>
            <span className="metric-delta delta-success">
              +{formatCurrency(sim.renewalExtraMonthly)}/mo extra
            </span>
          </div>
        </div>
      </div>

      {/* 3. Home Equity & Sale Proceeds Calculator */}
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

              <div className="card metric-card" style={{ background: 'var(--color-success-bg)', borderColor: 'var(--color-success-border)' }}>
                <span className="metric-label" style={{ color: 'var(--color-success)' }}>Cash Back If Sold Today</span>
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
                  {(100 - equityPct).toFixed(1)}% still owed
                </span>
              </div>
            </div>

            <div className="progress-bar-wrapper" style={{ marginBottom: 0 }}>
              <div className="progress-bar-header">
                <span style={{ color: 'var(--color-success)' }}>Equity: {equityPct.toFixed(1)}%</span>
                <span style={{ color: 'var(--color-text-secondary)' }}>Owed: {(100 - equityPct).toFixed(1)}%</span>
              </div>
              <div className="progress-bar-track" style={{ borderColor: 'var(--color-success-border)', backgroundColor: 'rgba(244, 63, 94, 0.15)' }}>
                <div className="progress-bar-fill" style={{ width: `${equityPct}%`, backgroundColor: 'var(--color-success)' }}>
                  <span className="progress-bar-amount">{formatCurrency(Math.max(0, equityBuilt), 0)}</span>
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
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, fontSize: '1.35rem', marginBottom: '1rem' }}>
        {config.termYears}-Year Term Breakdown
      </h2>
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
              {sim.termSummaries.map(term => (
                <tr key={term.termNumber}>
                  <td style={{ fontWeight: 600 }}>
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
                  <td style={{ color: 'var(--color-text-secondary)' }}>
                    {formatMonthYear(term.startDate)} – {formatMonthYear(term.endDate)}
                  </td>
                  <td style={{ textAlign: 'right' }}>{term.ratePct.toFixed(2)}%</td>
                  <td style={{ textAlign: 'right' }}>{formatCurrency(term.minPayment)}</td>
                  <td style={{ textAlign: 'right', color: term.extraMonthly > 0 ? 'var(--color-success)' : 'var(--color-text-secondary)' }}>
                    {formatCurrency(term.extraMonthly)}
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatCurrency(term.totalPayment)}</td>
                  <td style={{ textAlign: 'right', color: 'var(--color-success)' }}>{formatCurrency(term.principalPaid, 0)}</td>
                  <td style={{ textAlign: 'right', color: 'var(--color-danger)' }}>{formatCurrency(term.interestPaid, 0)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatCurrency(term.endingBalance, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

/**
 * @file frontend/src/features/InvestmentProjections/ui.tsx
 * @description Auto-tabbing Investment Groups UI displaying per-group YTD contributions,
 * total room available (with inline missing-config prompt), contribution velocity chart,
 * and interactive compound growth projections with schedule-derived recurring contributions.
 */

import { useState } from 'react';
import { Line } from 'react-chartjs-2';
import { useInvestmentProjections } from './api';
import type { InvestmentAccountSnapshot } from '@shared/types/InvestmentProjections';
import { buildGroupProjection } from '../../../../shared/features/InvestmentAccounts/index';

export interface InvestmentProjectionsDashboardProps {
  /** Trigger a refetch if the global sync time updates. */
  lastSyncTime: string | null;
}

const CHART_COLORS = ['#6366f1', '#10b981', '#3b82f6', '#f59e0b', '#ec4899'];

function formatContributionBadge(account: InvestmentAccountSnapshot): string {
  const monthly = Math.round(account.monthlyContribution).toLocaleString();
  if (account.contributionSource === 'schedule') {
    return `+$${monthly}/mo from Actual schedule`;
  }
  if (account.contributionSource === 'config') {
    return `+$${monthly}/mo configured`;
  }
  return '$0/mo (no schedule found)';
}

export function InvestmentProjectionsDashboard({ lastSyncTime }: InvestmentProjectionsDashboardProps) {
  const { data, loading, error } = useInvestmentProjections(lastSyncTime);

  const [selectedGroupName, setSelectedGroupName] = useState<string | null>(null);
  const [returnOverrides, setReturnOverrides] = useState<Record<string, number>>({});

  if (loading) return <div style={{ color: 'var(--color-text-secondary)' }}>Loading investment data...</div>;
  if (error) return <div style={{ color: 'var(--color-danger)' }}>Error loading investments: {error}</div>;
  if (!data || !data.hasInvestments || data.groups.length === 0) return null;

  const activeGroup =
    data.groups.find(g => g.groupName === selectedGroupName) ?? data.groups[0];

  const overridesForGroup: Record<string, number> = {};
  for (const acc of activeGroup.accounts) {
    const key = `${activeGroup.groupName}::${acc.accountName}`;
    overridesForGroup[acc.accountName] = returnOverrides[key] ?? acc.defaultReturnPct;
  }

  const currentYear = new Date().getFullYear();
  const liveSeries = buildGroupProjection(
    activeGroup.accounts,
    activeGroup.halfwayProjectionYear,
    activeGroup.fullProjectionYear,
    overridesForGroup,
    currentYear
  );

  const chartData = {
    labels: liveSeries.years.map(String),
    datasets: activeGroup.accounts.map((acc, idx) => ({
      label: acc.accountName,
      data: liveSeries.forecastData[acc.accountName] ?? [],
      borderColor: CHART_COLORS[idx % CHART_COLORS.length],
      borderWidth: 3,
      tension: 0.15,
      pointRadius: 3,
      pointHoverRadius: 6,
    })),
  };

  return (
    <>
      {/* Auto-generated group tabs */}
      <div className="tabs-container" style={{ marginBottom: '2rem', flexWrap: 'wrap' }}>
        {data.groups.map(group => (
          <button
            key={group.groupName}
            className={`tab-button ${activeGroup.groupName === group.groupName ? 'active' : ''}`}
            onClick={() => setSelectedGroupName(group.groupName)}
          >
            {group.groupName}
          </button>
        ))}
      </div>

      {/* 1. Group Contribution Summary */}
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, fontSize: '1.35rem', marginBottom: '1rem' }}>
        {activeGroup.groupName} — Contributions (YTD)
      </h2>
      <div className="card" style={{ marginBottom: '2rem' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '1.25rem',
            marginBottom: activeGroup.yearlyMaxContribution !== null || activeGroup.velocityChart ? '1.5rem' : 0,
          }}
        >
          {activeGroup.accounts.map(acc => (
            <div
              className="card metric-card"
              key={acc.accountName}
              style={{
                background: 'rgba(255,255,255,0.02)',
                borderColor: acc.found ? undefined : 'var(--color-warning-border)',
              }}
            >
              <span className="metric-label">{acc.accountName}</span>
              <span className="metric-value" style={{ fontSize: '1.4rem' }}>
                ${acc.ytdContribution.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              {!acc.found && (
                <span className="metric-delta" style={{ color: 'var(--color-warning)' }}>
                  Account not found in Actual
                </span>
              )}
            </div>
          ))}

          <div className="card metric-card" style={{ background: 'var(--color-success-bg)', borderColor: 'var(--color-success-border)' }}>
            <span className="metric-label" style={{ color: 'var(--color-success)' }}>Yearly Contribution</span>
            <span className="metric-value" style={{ fontSize: '1.4rem', color: 'var(--color-success)' }}>
              ${activeGroup.ytdTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            {activeGroup.yearlyMaxContribution !== null && activeGroup.yearlyMaxContribution > 0 && activeGroup.yearlyProgressPct !== null && (
              <span className="metric-delta delta-success">
                ${activeGroup.ytdTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} of $
                {activeGroup.yearlyMaxContribution.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (
                {(activeGroup.yearlyProgressPct * 100).toFixed(1)}%)
              </span>
            )}
          </div>

          {activeGroup.totalRoomAvailable !== null ? (
            <div className="card metric-card" style={{ background: 'var(--color-success-bg)', borderColor: 'var(--color-success-border)' }}>
              <span className="metric-label" style={{ color: 'var(--color-success)' }}>Total Room Available</span>
              <span className="metric-value" style={{ fontSize: '1.4rem', color: 'var(--color-success)' }}>
                ${activeGroup.totalRoomAvailable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              {activeGroup.totalRoomRemaining !== null && activeGroup.totalRoomProgressPct !== null && (
                <span className="metric-delta delta-success">
                  ${activeGroup.totalRoomRemaining.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} remaining (
                  {(activeGroup.totalRoomProgressPct * 100).toFixed(1)}% used)
                </span>
              )}
            </div>
          ) : (
            <div className="card metric-card" style={{ background: 'var(--color-warning-bg)', borderColor: 'var(--color-warning-border)' }}>
              <span className="metric-label" style={{ color: 'var(--color-warning)' }}>Total Room Available</span>
              <span className="metric-value" style={{ fontSize: '1.15rem', color: 'var(--color-warning)' }}>
                Not configured
              </span>
              <span className="metric-delta" style={{ color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                Add <code>total_room_available</code> in <code>ACTUAL_INVESTMENT_ACCOUNTS</code> to track total room.
              </span>
            </div>
          )}
        </div>

        {/* Yearly Limit Progress Bar */}
        {activeGroup.yearlyMaxContribution !== null && activeGroup.yearlyMaxContribution > 0 && activeGroup.yearlyProgressPct !== null && (
          <div className="progress-bar-wrapper" style={{ marginBottom: activeGroup.velocityChart ? '2rem' : 0 }}>
            <div className="progress-bar-header" style={{ color: 'var(--color-success)' }}>
              <span>Yearly Contribution Room</span>
              <span>Limit: ${activeGroup.yearlyMaxContribution.toLocaleString()}</span>
            </div>
            <div className="progress-bar-track" style={{ borderColor: 'var(--color-success-border)', backgroundColor: 'rgba(16, 185, 129, 0.05)' }}>
              <div className="progress-bar-fill" style={{ width: `${activeGroup.yearlyProgressPct * 100}%`, backgroundColor: 'var(--color-success)' }}>
                <span className="progress-bar-amount">
                  ${activeGroup.ytdTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
            {activeGroup.yearlyRemaining !== null && (
              <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '0.4rem', fontWeight: 600 }}>
                ${activeGroup.yearlyRemaining.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} remaining of $
                {activeGroup.yearlyMaxContribution.toLocaleString()} yearly limit
              </p>
            )}
          </div>
        )}

        {/* YTD Contribution Velocity Chart */}
        {activeGroup.velocityChart && (
          <div>
            <h3 style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '1rem', fontWeight: 700 }}>
              Contribution Velocity
            </h3>
            <div style={{ height: '300px', position: 'relative' }}>
              <Line
                data={activeGroup.velocityChart}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: {
                      position: 'bottom',
                      labels: { color: '#cbd5e1', font: { family: "'Plus Jakarta Sans', -apple-system, sans-serif" } }
                    },
                    tooltip: {
                      callbacks: {
                        label: (context) => `${context.dataset.label}: $${Math.round(context.raw as number).toLocaleString()}`
                      }
                    }
                  },
                  scales: {
                    x: {
                      grid: { color: 'rgba(255, 255, 255, 0.05)' },
                      ticks: { color: '#cbd5e1', font: { family: "'Plus Jakarta Sans', -apple-system, sans-serif" } }
                    },
                    y: {
                      grid: { color: 'rgba(255, 255, 255, 0.05)' },
                      ticks: {
                        color: '#cbd5e1',
                        font: { family: "'Plus Jakarta Sans', -apple-system, sans-serif" },
                        callback: (val) => `$${Number(val).toLocaleString()}`
                      }
                    }
                  }
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* 2. Interactive Forecast Section */}
      <h2 style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, fontSize: '1.35rem', marginBottom: '1rem' }}>
        {activeGroup.groupName} — Forecast
      </h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* Per-account return sliders */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: activeGroup.accounts.length > 1 ? 'repeat(auto-fit, minmax(300px, 1fr))' : '1fr',
            gap: '1.5rem',
          }}
        >
          {activeGroup.accounts.map(acc => {
            const key = `${activeGroup.groupName}::${acc.accountName}`;
            const returnPct = overridesForGroup[acc.accountName];
            return (
              <div className="slider-group" key={key} style={{ marginBottom: 0 }}>
                <div className="slider-header">
                  <span>{acc.accountName} Expected YoY Return</span>
                  <span className="slider-value">{returnPct}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="15"
                  step="0.5"
                  value={returnPct}
                  onChange={e => setReturnOverrides(prev => ({ ...prev, [key]: Number(e.target.value) }))}
                />
                <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                  Balance: ${acc.currentBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {formatContributionBadge(acc)}
                </div>
              </div>
            );
          })}
        </div>

        {/* Projection Metrics */}
        <div className="grid-cols-3" style={{ marginBottom: '0.5rem' }}>
          <div className="card metric-card">
            <span className="metric-label">Current Total</span>
            <span className="metric-value">
              ${liveSeries.totalCurrent.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="card metric-card">
            <span className="metric-label">
              Halfway Projection ({currentYear + activeGroup.halfwayProjectionYear})
            </span>
            <span className="metric-value">
              ${Math.round(liveSeries.totalHalfway).toLocaleString()}
            </span>
          </div>
          <div className="card metric-card">
            <span className="metric-label">
              Final Projection ({currentYear + activeGroup.fullProjectionYear})
            </span>
            <span className="metric-value">
              ${Math.round(liveSeries.totalFinal).toLocaleString()}
            </span>
          </div>
        </div>

        {/* Projections Chart */}
        <div className="card" style={{ height: '380px', position: 'relative' }}>
          <Line
            data={chartData}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: {
                  position: 'bottom',
                  labels: { color: '#cbd5e1', font: { family: "'Plus Jakarta Sans', -apple-system, sans-serif" } }
                },
                tooltip: {
                  callbacks: {
                    label: (context) => `${context.dataset.label}: $${Math.round(context.raw as number).toLocaleString()}`
                  }
                }
              },
              scales: {
                x: {
                  grid: { color: 'rgba(255, 255, 255, 0.05)' },
                  ticks: { color: '#cbd5e1', font: { family: "'Plus Jakarta Sans', -apple-system, sans-serif" } }
                },
                y: {
                  grid: { color: 'rgba(255, 255, 255, 0.05)' },
                  ticks: {
                    color: '#cbd5e1',
                    font: { family: "'Plus Jakarta Sans', -apple-system, sans-serif" },
                    callback: (val) => `$${Number(val).toLocaleString()}`
                  }
                }
              }
            }}
          />
        </div>
      </div>
    </>
  );
}

import Link from 'next/link';
import { LineChart } from '@/components/Charts';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { StatCard } from '@/components/StatCard';
import { issueTexts, issueTitle } from '@/i18n/issues';
import type { IssueCode } from '@/lib/analyzer/rules';

export const metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const d = await tenantRepo(db, ctx).dashboard();
  const s = t.status;
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t.dash.title}</h1>
          <p>{t.dash.subtitle}</p>
        </div>
        {d.sites === 0 && <Link className="btn btn-gold" href="/sites">{t.dash.addFirst}</Link>}
      </div>

      <section className="grid stats" style={{ marginBottom: 14 }}>
        <StatCard label={t.dash.sites} value={d.sites} state="live" stateLabel={s.live} />
        <StatCard label={t.dash.score} value={d.avgScore} state={d.avgScore === null ? 'empty' : 'live'}
          stateLabel={d.avgScore === null ? s.empty : s.live} note={d.avgScore === null ? t.dash.analysisNeeded : undefined} />
        <StatCard label={t.dash.traffic} value={d.traffic ? new Intl.NumberFormat(locale).format(d.traffic.current.clicks) : null}
          state={d.traffic ? 'live' : 'waiting'} stateLabel={d.traffic ? s.live : s.waiting} note={d.traffic ? t.gsc.last28 : t.dash.gscNeeded} />
        <StatCard label={t.dash.rankings} value={d.trackedKeywords || null} state={d.trackedKeywords ? 'live' : 'waiting'}
          stateLabel={d.trackedKeywords ? s.live : s.waiting} note={d.trackedKeywords ? undefined : t.dash.providerNeeded} />
        <StatCard label={t.dash.issues} value={d.recentCrawls.length ? d.openIssues : null} state={d.recentCrawls.length ? 'live' : 'empty'}
          stateLabel={d.recentCrawls.length ? s.live : s.empty} note={d.recentCrawls.length ? undefined : t.dash.analysisNeeded} />
        <StatCard label={t.dash.published} value={d.publishedArticles} state="live" stateLabel={s.live} />
        <StatCard label={t.dash.aiContent} value={d.aiContents} state="live" stateLabel={s.live} />
        <StatCard label="Google Search Console" value={d.gscConnected ? t.gsc.connected : null} state={d.gscConnected ? 'live' : 'waiting'}
          stateLabel={d.gscConnected ? s.live : s.waiting} />
      </section>

      <section className="grid two" style={{ marginBottom: 14 }}>
        <div className="card">
          <h2>{t.dash.chart}<span className={`badge ${d.traffic ? 'b-live' : 'b-empty'}`}>{d.traffic ? s.live : s.empty}</span></h2>
          {d.traffic ? (
            <LineChart names={[t.gsc.clicks, t.gsc.impressions]} height={200}
              labels={d.traffic.series.map((x) => x.key.slice(5).split('-').reverse().join('.'))}
              series={[d.traffic.series.map((x) => x.clicks), d.traffic.series.map((x) => x.impressions)]} />
          ) : <div className="chart-empty">{t.dash.noChart}</div>}
        </div>
        <div className="card">
          <h2>{t.dash.tasks}</h2>
          {d.openTasks.length ? (
            <ul className="list">
              {d.openTasks.map((task) => (
                <li key={task.id}>
                  <span>{task.data?.code && task.data.code in issueTexts[locale] ? issueTitle(locale, task.data.code as IssueCode, { n: task.data.n }) : task.title}
                    {task.data?.n && task.data.n > 1 ? <span className="sub"> · {task.data.n}×</span> : null}<br /><span className="sub">{task.domain}</span></span>
                  <span className="prio">P{task.priority}</span>
                </li>
              ))}
            </ul>
          ) : <div className="empty">{t.dash.noTasks}</div>}
        </div>
      </section>

      <section className="card">
        <h2>{t.dash.recent}</h2>
        {d.recentCrawls.length ? (
          <ul className="list">
            {d.recentCrawls.map((c) => (
              <li key={c.id}><Link href={`/analyzer/${c.id}`} className="domain">{c.domain}</Link><span className="sub">{c.score ?? '—'} · {dateFmt.format(c.createdAt)}</span></li>
            ))}
          </ul>
        ) : <div className="empty">{t.dash.noAnalysis}</div>}
      </section>
    </>
  );
}

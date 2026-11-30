import { useCallback, useEffect, useState } from 'react';
import './hq.css';
import type { HqActionName, HqOverview, HqTask } from './contract';
import { fetchOverview, HqHttpError, inTelegram, openTaskInNewTab, postAction, taskLink, wasLoginRejected } from './api';
import { undoAction } from './actions';
import { createFixtureOverview } from './fixture';
import { createSparseOverview } from './fixture-sparse';
import { Changes } from './changes';
import { Directions } from './directions';
import { Header, TopBar } from './header';
import { NowCard } from './now-card';
import { PaceBand } from './pace-band';
import { SourcesFooter } from './sources-footer';
import { ErrorState, HqSkeleton, UnavailableState } from './states';
import { TaskList } from './task-list';
import { useOverview } from './use-overview';
import { WeekCard } from './week';

const fixtureName = import.meta.env.DEV ? new URLSearchParams(location.search).get('fixture') : null;
const useFixture = fixtureName === '1' || fixtureName === 'sparse';
const loadFixture = () => Promise.resolve(fixtureName === 'sparse' ? createSparseOverview() : createFixtureOverview());
const NOTICE_MS = 3500;
const NOTICE_WITH_ACTION_MS = 7000;

interface Notice { text: string; action?: { label: string; run: () => void } }

/** Inside Telegram the Mini App navigates in place; in a browser the task opens in a new tab and HQ stays open. */
const openInTaska = (boardId: string, taskId: string) => {
  if (inTelegram()) { location.assign(taskLink(boardId, taskId)); return; }
  openTaskInNewTab(boardId, taskId);
};

function Dashboard({ overview, onAction }: { overview: HqOverview; onAction: (task: HqTask, action: HqActionName, date?: string) => void }) {
  return <div className="hq-shell">
    <TopBar overview={overview}/>
    <Header overview={overview} onOpen={openInTaska}/>
    <PaceBand pace={overview.pace}/>
    <div className="hq-main-grid" role="main">
      <div className="hq-left-col">
        <section className="hq-card hq-work-panel" aria-label="Задачи">
          <TaskList overview={overview} onAction={onAction} onOpen={openInTaska}>
            {overview.now && <NowCard task={overview.now} today={overview.today} onAction={onAction} onOpen={openInTaska}/>}
          </TaskList>
        </section>
        <WeekCard week={overview.week}/>
      </div>
      <aside className="hq-side-col" aria-label="Обзор направлений и изменений">
        <Directions directions={overview.directions}/>
        <Changes changes={overview.changes} today={overview.today}/>
      </aside>
    </div>
    <SourcesFooter sources={overview.sources} now={Date.now()}/>
  </div>;
}

export function HqScreen() {
  const { state, reload, retry } = useOverview(useFixture ? loadFixture : fetchOverview);
  const [notice, setNotice] = useState<Notice | null>(null);
  const say = useCallback((text: string, action?: Notice['action']) => setNotice({ text, action }), []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.action ? NOTICE_WITH_ACTION_MS : NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => { document.title = 'HQ'; }, []);

  const onAction = useCallback((task: HqTask, action: HqActionName, date?: string) => {
    if (useFixture) { say('Демо-режим: действие не выполняется'); return; }
    postAction(task.boardId, task.id, { action, version: task.version, ...(date ? { date } : {}) })
      .then((result) => {
        if (action === 'done') {
          say(`Готово: ${task.title}`, { label: 'Вернуть', run: () => {
            postAction(task.boardId, task.id, { action: undoAction(task.status), version: result.task.version })
              .then(() => reload(), () => say('Не удалось вернуть задачу'));
          } });
        }
        return reload();
      })
      .catch((error: unknown) => {
        if (error instanceof HqHttpError && error.incompleteChecklist) {
          say(`В карточке не закрыт чек-лист: ${error.incompleteChecklist}. Закрой пункты в Таске.`, { label: 'Открыть', run: () => openInTaska(task.boardId, task.id) });
          return;
        }
        if (error instanceof HqHttpError && error.status === 409) { say('Задача изменилась, обновил'); return reload(); }
        say('Не удалось выполнить действие');
      });
  }, [reload, say]);

  return <div className="hq">
    {state.kind === 'loading' && <HqSkeleton/>}
    {state.kind === 'unavailable' && <UnavailableState browser={!inTelegram()} rejected={wasLoginRejected()}/>}
    {state.kind === 'error' && <ErrorState onRetry={retry}/>}
    {state.kind === 'ready' && <Dashboard overview={state.overview} onAction={onAction}/>}
    {notice && <p className="hq-notice" role="status">
      <span>{notice.text}</span>
      {notice.action && <button type="button" className="hq-notice-action" onClick={() => { notice.action?.run(); setNotice(null); }}>{notice.action.label}</button>}
    </p>}
  </div>;
}

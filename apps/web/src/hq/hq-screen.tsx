import { useCallback, useEffect, useState } from 'react';
import './hq.css';
import type { HqActionName, HqOverview, HqTask } from './contract';
import { fetchOverview, HqHttpError, inTelegram, postAction, taskLink, telegramTaskLink, wasLoginRejected } from './api';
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

const openInTaska = (boardId: string, taskId: string) => {
  if (inTelegram()) { location.assign(taskLink(boardId, taskId)); return; }
  void telegramTaskLink(boardId, taskId).then((url) => { location.assign(url); }, () => { location.assign(taskLink(boardId, taskId)); });
};

function Dashboard({ overview, onAction }: { overview: HqOverview; onAction: (task: HqTask, action: HqActionName, date?: string) => void }) {
  return <div className="hq-shell">
    <TopBar overview={overview}/>
    <Header overview={overview} onOpen={openInTaska}/>
    <PaceBand pace={overview.pace}/>
    <div className="hq-main-grid" role="main">
      <section className="hq-card hq-work-panel" aria-label="Задачи">
        <TaskList overview={overview} onAction={onAction} onOpen={openInTaska}>
          {overview.now && <NowCard task={overview.now} today={overview.today} onAction={onAction} onOpen={openInTaska}/>}
        </TaskList>
      </section>
      <aside className="hq-side-col" aria-label="Обзор направлений и изменений">
        <WeekCard week={overview.week}/>
        <Directions directions={overview.directions}/>
        <Changes changes={overview.changes} today={overview.today}/>
      </aside>
    </div>
    <SourcesFooter sources={overview.sources} now={Date.now()}/>
  </div>;
}

export function HqScreen() {
  const { state, reload, retry } = useOverview(useFixture ? loadFixture : fetchOverview);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => { document.title = 'HQ'; }, []);

  const onAction = useCallback((task: HqTask, action: HqActionName, date?: string) => {
    if (useFixture) { setNotice('Демо-режим: действие не выполняется'); return; }
    postAction(task.boardId, task.id, { action, version: task.version, ...(date ? { date } : {}) })
      .then(() => reload())
      .catch((error: unknown) => {
        if (error instanceof HqHttpError && error.status === 409) { setNotice('Задача изменилась, обновил'); return reload(); }
        setNotice('Не удалось выполнить действие');
      });
  }, [reload]);

  return <div className="hq">
    {state.kind === 'loading' && <HqSkeleton/>}
    {state.kind === 'unavailable' && <UnavailableState browser={!inTelegram()} rejected={wasLoginRejected()}/>}
    {state.kind === 'error' && <ErrorState onRetry={retry}/>}
    {state.kind === 'ready' && <Dashboard overview={state.overview} onAction={onAction}/>}
    {notice && <p className="hq-notice" role="status">{notice}</p>}
  </div>;
}

import AztecCalendar from '../features/calendar/AztecCalendar';
import AutocorrectNotepad from '../features/notepad/AutocorrectNotepad';
import Clock from '../features/clock/Clock.jsx';
import BinaryCalculator from '../features/extras/BinaryCalculator';
import ReversePomodoro from '../features/pomodoro/ReversePomodoro';
import ReverseEisenhower from '../features/tasks/ReverseEisenhower';

import { APP_CATALOG } from './appCatalog.js';

const components = {
  'aztec-calendar': AztecCalendar,
  'autocorrect-notepad': AutocorrectNotepad,
  'reverse-eisenhower': ReverseEisenhower,
  'reverse-pomodoro': ReversePomodoro,
  'binary-calculator': BinaryCalculator,
  'delayed-alarm': Clock,
};

export const APP_REGISTRY = APP_CATALOG.map((app) => ({
  ...app,
  component: components[app.id],
}));

export function getAppById(id) {
  return APP_REGISTRY.find((app) => app.id === id) || null;
}

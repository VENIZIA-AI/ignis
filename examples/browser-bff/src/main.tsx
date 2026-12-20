import 'reflect-metadata';

import { createRoot } from 'react-dom/client';

import './styles.css';
import { getError } from '@venizia/ignis-helpers/core';
import { BFFFetchBridge } from '@venizia/ignis-worker';
import { App } from './app/App';
import { BrowserContainer } from './app/application';
import { bff, BFF_BASE_PATH } from './bff';

/**
 * Order matters and is not cosmetic: the bridge has to own `fetch` before the first render, or
 * the first data-provider call leaves the page and 404s against the dev server.
 */
BFFFetchBridge.install({ transport: bff, basePath: BFF_BASE_PATH });

const container = new BrowserContainer();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw getError({ message: '[main] #root is missing from index.html' });
}

createRoot(rootElement).render(<App container={container} />);

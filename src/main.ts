import '@fontsource/ibm-plex-sans-condensed/400.css';
import '@fontsource/ibm-plex-sans-condensed/500.css';
import '@fontsource/ibm-plex-sans-condensed/600.css';
import './style.css';
import { App } from './ui/app';

declare global {
  interface Window {
    /** For the browser tests. */
    photonBench: App;
  }
}

try {
  window.photonBench = new App();
} catch (error) {
  const note = document.createElement('p');
  note.className = 'unsupported';
  note.textContent = `Photon Bench cannot run here. ${error instanceof Error ? error.message : ''} Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration on.`;
  document.querySelector('main')!.replaceChildren(note);
}

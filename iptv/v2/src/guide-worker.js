import { readGuide } from './guide-reader.js';

self.onmessage = async ({ data }) => {
  const progress = (text) => self.postMessage({ progress: text });
  progress('Reading schedule…');
  self.postMessage(await readGuide(data, progress));
};

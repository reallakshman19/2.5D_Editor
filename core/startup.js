// Keep this entry dependency-free: it must run even if the app module graph fails.
const banner = document.getElementById('hifi-startup');
const message = document.getElementById('hifi-startup-message');
const reload = document.getElementById('hifi-startup-reload');
const surfaces = ['hifi-topbar', 'hifi-main'].map(id => document.getElementById(id));
const statuses = ['hifi-viewer-status', 'hifi-status-text'].map(id => document.getElementById(id));
const slow = setTimeout(() => {
  message.textContent = 'Still loading the editor. Project tools are not available yet.';
}, 12000);
reload.addEventListener('click', () => location.reload());

try {
  const { boot } = await import('./app.js');
  await boot();
  banner.dataset.state = 'ready';
  banner.hidden = true;
  for (const surface of surfaces) surface.inert = false;
  for (const status of statuses) if (status.textContent === 'Starting editor…') status.textContent = 'Ready';
} catch (error) {
  banner.dataset.state = 'failed';
  message.textContent = 'The editor could not start. No project was opened. Reload to try again.';
  reload.hidden = false;
  for (const status of statuses) status.textContent = 'Editor not started';
  console.error('EDITOR_STARTUP_FAILED', error);
} finally {
  clearTimeout(slow);
}

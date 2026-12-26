import {canSetValveOperator, valveOperatorClock, valveOperatorCommand} from '../../core/engineering/valve-operator.js';

export function appendValveOperatorEditor(container, component, engine, {isCurrent, onChange, onStatus}) {
  if (!canSetValveOperator(component)) return;
  const form = document.createElement('form'), label = document.createElement('label');
  const input = document.createElement('input'), apply = document.createElement('button'), status = document.createElement('div');
  input.type = 'number';
  input.step = 'any';
  input.value = String(Number(valveOperatorClock(component.geometry).toFixed(4)));
  label.append('Valve operator angle (°)',input);
  input.title = 'Turn about the pipe axis from the default upright direction';
  apply.textContent = 'Set valve operator';
  status.setAttribute('aria-live','polite');
  form.append(label,apply,status);
  container.append(form);
  form.onsubmit = async event => {
    event.preventDefault();
    if (!isCurrent() || apply.disabled) return;
    const source = engine.getState().model;
    apply.disabled = true;
    try {
      const angle = input.value.trim() === '' ? null : input.valueAsNumber;
      const result = await engine.executePrepared([valveOperatorCommand(component,angle)], {
        isCurrent:() => isCurrent() && engine.getState().model === source,
      });
      if (result && isCurrent()) {
        onStatus?.('Valve operator orientation saved');
        onChange();
      }
    } catch(error) {
      status.textContent = error.message;
    } finally {
      apply.disabled = false;
    }
  };
}

import type { PrintSettings } from '../domain/types';

interface PrintSettingsFieldsProps {
  settings: PrintSettings;
  onChange: (patch: Partial<PrintSettings>) => void;
  /** Layout class of the background checkbox in the host view. */
  toggleClassName: string;
  scaleLabel?: string;
  backgroundHint?: string;
}

const SCALES = [0.75, 0.9, 1, 1.1, 1.25];

/** Paper, orientation, margin, scale and background fields shared by popup and manager. */
export function PrintSettingsFields({
  settings,
  onChange,
  toggleClassName,
  scaleLabel = 'Escala',
  backgroundHint = 'Conserva colores e imágenes.',
}: PrintSettingsFieldsProps) {
  return (
    <>
      <label className="field">
        <span>Papel</span>
        <select
          value={settings.paper}
          onChange={(event) => onChange({ paper: event.target.value as PrintSettings['paper'] })}
        >
          <option value="letter">Carta</option>
          <option value="a4">A4</option>
        </select>
      </label>
      <label className="field">
        <span>Orientación</span>
        <select
          value={settings.orientation}
          onChange={(event) => onChange({
            orientation: event.target.value as PrintSettings['orientation'],
          })}
        >
          <option value="portrait">Vertical</option>
          <option value="landscape">Horizontal</option>
        </select>
      </label>
      <label className="field">
        <span>Margen</span>
        <select
          value={settings.marginInches}
          onChange={(event) => onChange({ marginInches: Number(event.target.value) })}
        >
          <option value="0.25">Estrecho</option>
          <option value="0.5">Normal</option>
          <option value="0.75">Amplio</option>
        </select>
      </label>
      <label className="field">
        <span>{scaleLabel}</span>
        <select
          value={settings.scale}
          onChange={(event) => onChange({ scale: Number(event.target.value) })}
        >
          {SCALES.map((scale) => (
            <option key={scale} value={scale}>{Math.round(scale * 100)}%</option>
          ))}
        </select>
      </label>
      <label className={toggleClassName}>
        <input
          type="checkbox"
          checked={settings.printBackground}
          onChange={(event) => onChange({ printBackground: event.target.checked })}
        />
        <span><strong>Imprimir fondos</strong><small>{backgroundHint}</small></span>
      </label>
    </>
  );
}

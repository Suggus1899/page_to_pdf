import type { PrintSettings } from '../domain/types';
import { copy } from '../i18n/es';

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
  scaleLabel = copy.settings.scale,
  backgroundHint = copy.settings.backgroundHint,
}: PrintSettingsFieldsProps) {
  return (
    <>
      <label className="field">
        <span>{copy.settings.paper}</span>
        <select
          value={settings.paper}
          onChange={(event) => onChange({ paper: event.target.value as PrintSettings['paper'] })}
        >
          <option value="letter">{copy.settings.letter}</option>
          <option value="a4">{copy.settings.a4}</option>
        </select>
      </label>
      <label className="field">
        <span>{copy.settings.orientation}</span>
        <select
          value={settings.orientation}
          onChange={(event) => onChange({
            orientation: event.target.value as PrintSettings['orientation'],
          })}
        >
          <option value="portrait">{copy.settings.portrait}</option>
          <option value="landscape">{copy.settings.landscape}</option>
        </select>
      </label>
      <label className="field">
        <span>{copy.settings.margin}</span>
        <select
          value={settings.marginInches}
          onChange={(event) => onChange({ marginInches: Number(event.target.value) })}
        >
          <option value="0.25">{copy.settings.marginNarrow}</option>
          <option value="0.5">{copy.settings.marginNormal}</option>
          <option value="0.75">{copy.settings.marginWide}</option>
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
        <span><strong>{copy.settings.printBackground}</strong><small>{backgroundHint}</small></span>
      </label>
    </>
  );
}

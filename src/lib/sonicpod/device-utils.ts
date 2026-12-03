/**
 * Pure utilities for SonicPod peripheral detection & media-key PTT debouncing.
 */

export interface AudioDeviceSummary {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  isSuggestedPeripheral: boolean;
}

export function isWs858MicLabel(label: string): boolean {
  return /\bws[\s-]?858\b|bluetooth.*hands-?free|hfp|wster/i.test(label);
}

export function isWs857OutputLabel(label: string): boolean {
  return /\bws[\s-]?857\b|\bmz[\s-]?ws[\s-]?857\b|usb\s*audio|usb\s*speaker/i.test(label);
}

export function summarizeMediaDevices(
  devices: Array<{ deviceId: string; kind: string; label?: string }>
): {
  inputs: AudioDeviceSummary[];
  outputs: AudioDeviceSummary[];
  suggestedInputId: string;
  suggestedOutputId: string;
} {
  const inputs: AudioDeviceSummary[] = [];
  const outputs: AudioDeviceSummary[] = [];
  let inputFallbackIndex = 1;
  let outputFallbackIndex = 1;

  for (const d of devices) {
    if (!d.deviceId) continue;
    if (d.kind === 'audioinput') {
      const label = d.label?.trim() || `Microphone ${inputFallbackIndex++}`;
      inputs.push({
        deviceId: d.deviceId,
        label,
        kind: 'audioinput',
        isSuggestedPeripheral: isWs858MicLabel(label),
      });
    } else if (d.kind === 'audiooutput') {
      const label = d.label?.trim() || `Speaker Output ${outputFallbackIndex++}`;
      outputs.push({
        deviceId: d.deviceId,
        label,
        kind: 'audiooutput',
        isSuggestedPeripheral: isWs857OutputLabel(label),
      });
    }
  }

  const suggestedInput =
    inputs.find((item) => item.isSuggestedPeripheral) || inputs[0];
  const suggestedOutput =
    outputs.find((item) => item.isSuggestedPeripheral) || outputs[0];

  return {
    inputs,
    outputs,
    suggestedInputId: suggestedInput?.deviceId || '',
    suggestedOutputId: suggestedOutput?.deviceId || '',
  };
}

export function shouldAcceptPttMediaKey(
  key: string,
  lastTriggeredAt: number,
  now = Date.now(),
  debounceMs = 650
): boolean {
  if (key !== 'MediaPlayPause' && key !== 'F8') {
    return false;
  }
  return now - lastTriggeredAt >= debounceMs;
}

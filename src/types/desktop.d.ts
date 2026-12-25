export interface DesktopStemManagerState {
  status: 'stopped' | 'checking' | 'starting' | 'running' | 'external' | 'error';
  managed?: boolean;
  port?: number;
  url?: string;
  pid?: number | null;
  device?: string | null;
  deviceName?: string | null;
  pythonExecutable?: string | null;
  pythonVersion?: string | null;
  missingPackages?: string[];
  error?: string | null;
}

export interface DesktopInfo {
  isDesktop: boolean;
  appName: string;
  version: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  cloudBackendUrl: string;
  stemStorageDir: string;
}

export interface SonicForgeDesktopBridge {
  isDesktop: boolean;
  getInfo: () => Promise<DesktopInfo>;
  getStemStatus: () => Promise<DesktopStemManagerState>;
  checkStemEnv: () => Promise<DesktopStemManagerState>;
  startStemServer: () => Promise<DesktopStemManagerState>;
  stopStemServer: () => Promise<DesktopStemManagerState>;
  getStemLogs: () => Promise<string[]>;
  openFolder: (kind: 'storage' | 'stem-server') => Promise<boolean>;
  openExternalUrl: (url: string) => Promise<boolean>;
  saveCloudConfig: (payload: { cloudBackendUrl: string }) => Promise<{
    ok: boolean;
    cloudBackendUrl?: string;
    error?: string;
  }>;
  selectAudioFile: () => Promise<{
    cancelled: boolean;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    bytes?: Uint8Array;
    error?: string;
  }>;
  onStemStatusChange: (cb: (state: DesktopStemManagerState) => void) => () => void;
  onNavigate: (cb: (route: string) => void) => () => void;
  onTogglePanel: (cb: () => void) => () => void;
}

declare global {
  interface Window {
    sonicforgeDesktop?: SonicForgeDesktopBridge;
    __openSonicForgeDesktopPanel?: () => void;
  }
}

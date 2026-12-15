import { useEffect, useState } from 'react';
import { getAppConfig } from '../services/cameras';

type AppConfig = Awaited<ReturnType<typeof getAppConfig>>;

export function useAppConfig(): AppConfig | null {
  const [config, setConfig] = useState<AppConfig | null>(null);
  useEffect(() => {
    let active = true;
    void getAppConfig().then((value) => active && setConfig(value));
    return () => {
      active = false;
    };
  }, []);
  return config;
}

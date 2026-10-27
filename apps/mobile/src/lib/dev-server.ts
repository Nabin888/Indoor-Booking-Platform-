import Constants from 'expo-constants';
import { NativeModules } from 'react-native';

export function devServerUrl(): string | undefined {
  const source = NativeModules.SourceCode as
    | {
        scriptURL?: string;
        getConstants?: () => { scriptURL?: string };
      }
    | undefined;
  const script = source?.getConstants?.().scriptURL || source?.scriptURL;
  if (script && /^https?:\/\//.test(script)) return script;
  const host = Constants.expoConfig?.hostUri;
  return host ? (/^https?:\/\//.test(host) ? host : `http://${host}`) : undefined;
}

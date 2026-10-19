import { Platform, Share } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
export async function shareBooking(
  message: string,
): Promise<'shared' | 'copied' | 'cancelled' | 'copy'> {
  try {
    const result = await Share.share({ message });
    return result.action === Share.dismissedAction ? 'cancelled' : 'shared';
  } catch {
    return 'copy';
  }
}
export async function downloadPass(svg: string, fileName: string): Promise<'saved' | 'cancelled'> {
  if (Platform.OS === 'android') {
    const permission = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!permission.granted) return 'cancelled';
    const uri = await FileSystem.StorageAccessFramework.createFileAsync(
      permission.directoryUri,
      fileName.replace(/\.svg$/, ''),
      'image/svg+xml',
    );
    await FileSystem.writeAsStringAsync(uri, svg, { encoding: 'utf8' });
    return 'saved';
  }
  if (!FileSystem.cacheDirectory) throw new Error('Pass export is unavailable on this device.');
  const uri = `${FileSystem.cacheDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(uri, svg, { encoding: 'utf8' });
  try {
    const result = await Share.share({ url: uri, title: 'Save your Keldim pass' });
    return result.action === Share.dismissedAction ? 'cancelled' : 'saved';
  } finally {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  }
}

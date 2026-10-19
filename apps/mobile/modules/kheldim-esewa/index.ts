import { requireOptionalNativeModule } from 'expo';

export type NativeEsewaIntent = {
  bookingId: string;
  clientId: string;
  secretKey: string;
  environment: 'test' | 'production';
  productId: string;
  productName: string;
  amount: string;
  callbackUrl: string;
  expiresAt: string;
};
export type NativeEsewaResult = { status: 'success' | 'cancelled'; reference?: string };

export function nativeEsewa() {
  const native = requireOptionalNativeModule<{
    pay(options: NativeEsewaIntent): Promise<NativeEsewaResult>;
  }>('KheldimEsewa');
  if (!native)
    throw new Error(
      'Native eSewa requires a Kheldim Android/iOS custom build. It is not available in Expo Go.',
    );
  return native;
}

export async function payWithNativeEsewa(intent: NativeEsewaIntent): Promise<NativeEsewaResult> {
  const native = nativeEsewa();
  if (Date.parse(intent.expiresAt) <= Date.now())
    throw new Error('The reservation hold has expired. Choose your time again.');
  return native.pay(intent);
}

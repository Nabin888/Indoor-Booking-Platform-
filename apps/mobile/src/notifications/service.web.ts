import { EMPTY_PUSH_STATE, type PushState, type PushData } from './types';
export const pushClient = {
  observe(
    onState: (state: PushState) => void,
    _onOpen: (data: PushData) => void,
    _onInbox: () => void,
  ) {
    onState(EMPTY_PUSH_STATE);
    return () => {};
  },
  async syncUser(_userId: string | null) {},
  async enable(_userId: string) {},
  async disable(_userId: string) {},
  async developmentToken(): Promise<string | null> {
    return null;
  },
};

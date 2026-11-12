import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { Image } from 'expo-image';
import { parseDeepLink } from '@kheldim/domain';
import { playSpotHome as p } from '@kheldim/design-tokens';
import { gateway, type Announcement } from '../lib/gateway';
import { Icon, Text } from './ui';

const DISMISSED = 'kheldim.announcements.dismissed.v1';
const SEEN = 'kheldim.announcements.seen.v1';
/** Pop-ups shown during this app session (ONCE_PER_SESSION). */
const shownThisSession = new Set<string>();
const key = (a: Announcement) => `${a.id}:${a.version}`;
async function readSet(name: string) {
  try {
    return new Set<string>(JSON.parse((await AsyncStorage.getItem(name)) ?? '[]'));
  } catch {
    return new Set<string>();
  }
}
async function remember(name: string, value: string) {
  const set = await readSet(name);
  set.add(value);
  await AsyncStorage.setItem(name, JSON.stringify([...set].slice(-200)));
}
function open(link: string | null) {
  // Content links are re-validated on the device; anything off the allowlist is ignored.
  const target = link ? parseDeepLink(link) : null;
  if (target) router.push(target as Href);
}

/** Banners, cards and pop-ups published from the admin portal. Plain text only; never HTML. */
export function HomeAnnouncements() {
  const { data = [] } = useQuery({
    queryKey: ['announcements'],
    queryFn: gateway.announcements,
    staleTime: 60000,
  });
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [popup, setPopup] = useState<Announcement | null>(null);
  useEffect(() => {
    void readSet(DISMISSED).then(setDismissed);
  }, []);
  useEffect(() => {
    void (async () => {
      const seen = await readSet(SEEN);
      const next = data.find(
        (a) =>
          a.placement === 'POPUP' &&
          a.dismissible &&
          !shownThisSession.has(key(a)) &&
          !(a.frequency === 'ONCE_PER_USER' && seen.has(key(a))),
      );
      if (next) setPopup(next);
    })();
  }, [data]);
  // A pop-up that cannot be dismissed is shown as a persistent banner instead of blocking the app.
  const inline = data
    .filter((a) => (a.placement !== 'POPUP' || !a.dismissible) && !dismissed.has(key(a)))
    .slice(0, 2);
  function dismiss(a: Announcement) {
    setDismissed((d) => new Set(d).add(key(a)));
    void remember(DISMISSED, key(a));
  }
  function closePopup() {
    if (!popup) return;
    shownThisSession.add(key(popup));
    void remember(SEEN, key(popup));
    setPopup(null);
  }
  if (!inline.length && !popup) return null;
  return (
    <>
      {inline.map((a) => {
        const notice = a.kind === 'CRITICAL' || a.kind === 'MAINTENANCE';
        return (
          <View
            key={a.id}
            style={[
              styles.card,
              notice
                ? a.kind === 'CRITICAL'
                  ? styles.critical
                  : styles.maintenance
                : styles.promo,
            ]}
            accessibilityRole="summary"
          >
            {!!a.imageUrl && !notice && (
              <Image
                source={{ uri: a.imageUrl }}
                style={styles.image}
                contentFit="cover"
                loading="eager"
                accessible={false}
              />
            )}
            <View style={{ flex: 1 }}>
              <Text weight="bold" style={[styles.title, notice && styles.noticeText]}>
                {a.title}
              </Text>
              <Text style={[styles.body, notice && styles.noticeText]}>{a.body}</Text>
              {!!a.ctaLabel && !!a.ctaLink && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => open(a.ctaLink)}
                  style={styles.cta}
                  hitSlop={6}
                >
                  <Text weight="bold" style={styles.ctaText}>
                    {a.ctaLabel} →
                  </Text>
                </Pressable>
              )}
            </View>
            {a.dismissible && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Dismiss ${a.title}`}
                onPress={() => dismiss(a)}
                hitSlop={10}
              >
                <Icon name="close" size={18} color={notice ? p.ink : '#FFFFFF'} />
              </Pressable>
            )}
          </View>
        );
      })}
      <Modal transparent animationType="fade" visible={!!popup} onRequestClose={closePopup}>
        <View style={styles.backdrop}>
          {popup && (
            <View style={styles.popup} accessibilityViewIsModal>
              {!!popup.imageUrl && (
                <Image
                  source={{ uri: popup.imageUrl }}
                  style={styles.popupImage}
                  contentFit="cover"
                  loading="eager"
                  accessible={false}
                />
              )}
              <Text weight="bold" style={styles.popupTitle}>
                {popup.title}
              </Text>
              <Text style={styles.popupBody}>{popup.body}</Text>
              <View style={styles.popupActions}>
                <Pressable accessibilityRole="button" onPress={closePopup} style={styles.secondary}>
                  <Text weight="medium" style={{ color: p.ink }}>
                    Close
                  </Text>
                </Pressable>
                {!!popup.ctaLabel && !!popup.ctaLink && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      const link = popup.ctaLink;
                      closePopup();
                      open(link);
                    }}
                    style={[styles.cta, { marginTop: 0 }]}
                  >
                    <Text weight="bold" style={styles.ctaText}>
                      {popup.ctaLabel}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          )}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderRadius: 16,
    padding: 14,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  promo: { backgroundColor: p.ink },
  maintenance: { backgroundColor: '#FFF5DB', borderWidth: 1, borderColor: '#F3D58A' },
  critical: { backgroundColor: '#FDECEC', borderWidth: 1, borderColor: '#F5B5B5' },
  image: { width: 56, height: 56, borderRadius: 12 },
  title: { color: '#FFFFFF', fontSize: 15, lineHeight: 20 },
  body: { color: '#E6E8EF', fontSize: 13, lineHeight: 18, marginTop: 2 },
  noticeText: { color: p.ink },
  cta: {
    alignSelf: 'flex-start',
    marginTop: 10,
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: p.lime,
    justifyContent: 'center',
  },
  ctaText: { color: p.ink, fontSize: 13, lineHeight: 18 },
  backdrop: { flex: 1, backgroundColor: '#0F172A80', justifyContent: 'center', padding: 24 },
  popup: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  popupImage: { width: '100%', height: 140, borderRadius: 14, marginBottom: 14 },
  popupTitle: { fontSize: 19, lineHeight: 24, color: p.ink },
  popupBody: { fontSize: 14, lineHeight: 20, color: '#475569', marginTop: 6 },
  popupActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 12,
    marginTop: 18,
  },
  secondary: { minHeight: 34, paddingHorizontal: 12, justifyContent: 'center' },
});

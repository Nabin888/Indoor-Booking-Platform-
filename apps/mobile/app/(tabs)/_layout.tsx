import React from 'react';
import { Tabs } from 'expo-router';
import { PlaySpotTabBar } from '../../src/components/PlaySpotTabBar';
export default function TabLayout() {
  return (
    <Tabs tabBar={(props) => <PlaySpotTabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="bookings" options={{ title: 'My Bookings' }} />
      <Tabs.Screen name="explore" options={{ title: 'Book Now' }} />
      <Tabs.Screen name="chat" options={{ title: 'Chat' }} />
      <Tabs.Screen name="store" options={{ title: 'Stores' }} />
      <Tabs.Screen name="community" options={{ href: null }} />
      <Tabs.Screen name="profile" options={{ href: null }} />
    </Tabs>
  );
}

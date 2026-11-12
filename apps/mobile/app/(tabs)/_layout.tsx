import React from 'react';
import { Tabs } from 'expo-router';
import { PlaySpotTabBar } from '../../src/components/PlaySpotTabBar';
export default function TabLayout() {
  return (
    <Tabs tabBar={(props) => <PlaySpotTabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="bookings" options={{ title: 'My Bookings' }} />
      <Tabs.Screen name="book" options={{ title: 'Book Now' }} />
      <Tabs.Screen name="chat" options={{ title: 'Chat' }} />
      <Tabs.Screen name="store" options={{ title: 'Stores' }} />
      {/* Reachable by links but not shown in PlaySpotTabBar. Avoid `href: null`: in expo-router 58
          it marks a tab hidden, and hidden tabs redirect instead of opening. */}
      <Tabs.Screen name="explore" options={{ title: 'Explore' }} />
      <Tabs.Screen name="sport/[id]" options={{ title: 'Sport' }} />
      <Tabs.Screen name="community" options={{ title: 'Community' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}

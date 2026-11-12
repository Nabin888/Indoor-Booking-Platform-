import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import BookCourtScreen from '../../../src/screens/BookCourtScreen';

export default function SportCourts() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Remount per sport so Quick Book and the filters start fresh for each one.
  return <BookCourtScreen key={id} sportId={id} />;
}

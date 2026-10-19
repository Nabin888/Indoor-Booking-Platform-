// Exact, locally packaged exports from Figma frame 2:15. Keep SVG source dimensions intact.
import royal from '../../assets/playspot/717da.png';
import velocity from '../../assets/playspot/06e42.png';
import apex from '../../assets/playspot/de389.png';
import logo from '../../assets/playspot/b3d17.svg';
import bell from '../../assets/playspot/f346e.svg';
import user from '../../assets/playspot/91928.svg';
import search from '../../assets/playspot/7dc64.svg';
import filter from '../../assets/playspot/27092.svg';
import smallBall from '../../assets/playspot/c70bc.svg';
import court from '../../assets/playspot/b0f46.svg';
import calendar from '../../assets/playspot/c2592.svg';
import futsal from '../../assets/playspot/e4b33.svg';
import racket from '../../assets/playspot/3f946.svg';
import basketball from '../../assets/playspot/cc4d8.svg';
import cricket from '../../assets/playspot/446e6.svg';
import more from '../../assets/playspot/636f9.svg';
import favorite from '../../assets/playspot/fc2ec.svg';
import home from '../../assets/playspot/5fbc1.svg';
import bookings from '../../assets/playspot/fd852.svg';
import book from '../../assets/playspot/ad5b6.svg';
import chat from '../../assets/playspot/51a1e.svg';
import store from '../../assets/playspot/e0c93.svg';
export const playSpotAssets = {
  royal,
  velocity,
  apex,
  logo,
  bell,
  user,
  search,
  filter,
  smallBall,
  court,
  calendar,
  futsal,
  racket,
  basketball,
  cricket,
  more,
  favorite,
  home,
  bookings,
  book,
  chat,
  store,
} as const;
export type PlaySpotAsset = keyof typeof playSpotAssets;

import type { NativeStackScreenProps } from '@react-navigation/native-stack';

/** Écrans de l'application et leurs paramètres. */
export type RootStackParamList = {
  Tournaments: undefined;
  Tournament: { slug: string; name: string };
};

export type ScreenProps<Name extends keyof RootStackParamList> = NativeStackScreenProps<
  RootStackParamList,
  Name
>;

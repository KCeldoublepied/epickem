import { configure } from '@testing-library/react-native';

// Les `findBy…` attendent 1 s par défaut. Le premier écran rendu dans une CI chargée (tests des
// autres paquets en parallèle, cache vide) peut mettre plus longtemps : on leur laisse 5 s.
configure({ asyncUtilTimeout: 5000 });

import { Component, type ReactNode } from "react";

type Props = { secours: ReactNode; children: ReactNode };

/** Retient une panne d'affichage. Sans elle, React retire tout l'écran et la fenêtre devient vide. */
export class Garde extends Component<Props, { panne: boolean }> {
  override state = { panne: false };
  static getDerivedStateFromError = () => ({ panne: true });
  override componentDidCatch(e: unknown) {
    console.error(e);
  }
  override render() {
    return this.state.panne ? this.props.secours : this.props.children;
  }
}

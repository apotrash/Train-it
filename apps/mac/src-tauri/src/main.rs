fn main() {
    // Lancé par l'app Claude : pas de fenêtre, seulement ses questions et les réponses.
    if std::env::args().any(|a| a == "--claude") {
        return train_it::repondre_a_claude();
    }
    train_it::lancer();
}

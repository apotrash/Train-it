use chrono::{DateTime, SecondsFormat, Utc};

/// Format unique des instants en base : l'ordre alphabétique est aussi l'ordre du temps.
pub fn iso(t: DateTime<Utc>) -> String {
    t.to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn maintenant() -> String {
    iso(Utc::now())
}

pub fn lire(s: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(s).ok().map(|t| t.with_timezone(&Utc))
}

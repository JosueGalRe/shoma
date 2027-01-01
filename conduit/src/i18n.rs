//! Fluent messages shared by the window, tray, notifications and menu bar.

use std::sync::LazyLock;

use fluent_bundle::{concurrent::FluentBundle, FluentArgs, FluentResource};
use unic_langid::LanguageIdentifier;

type Bundle = FluentBundle<FluentResource>;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Language {
    En,
    Es,
    PtBr,
    Fr,
    De,
    It,
    Pl,
    Tr,
    Ko,
    Ja,
    ZhTw,
    Ru,
}

impl Language {
    pub const DEFAULT: Self = Self::En;

    /// In the order shown in Settings.
    pub const ALL: [Self; 12] = [
        Self::Es,
        Self::En,
        Self::PtBr,
        Self::Fr,
        Self::De,
        Self::It,
        Self::Pl,
        Self::Tr,
        Self::Ko,
        Self::Ja,
        Self::ZhTw,
        Self::Ru,
    ];

    pub fn from_tag(tag: &str) -> Self {
        let normalized = tag.trim().replace('_', "-");
        if let Some(exact) = Self::ALL
            .into_iter()
            .find(|language| normalized.eq_ignore_ascii_case(language.tag()))
        {
            return exact;
        }

        let primary = normalized.split('-').next().unwrap_or_default();
        Self::ALL
            .into_iter()
            .find(|language| {
                let candidate_primary = language.tag().split('-').next().unwrap_or_default();
                !primary.is_empty() && primary.eq_ignore_ascii_case(candidate_primary)
            })
            .unwrap_or(Self::DEFAULT)
    }

    pub const fn tag(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Es => "es",
            Self::PtBr => "pt-BR",
            Self::Fr => "fr",
            Self::De => "de",
            Self::It => "it",
            Self::Pl => "pl",
            Self::Tr => "tr",
            Self::Ko => "ko",
            Self::Ja => "ja",
            Self::ZhTw => "zh-TW",
            Self::Ru => "ru",
        }
    }

    pub const fn uses_12_hour_clock(self) -> bool {
        match self {
            Self::En => true,
            Self::Es
            | Self::PtBr
            | Self::Fr
            | Self::De
            | Self::It
            | Self::Pl
            | Self::Tr
            | Self::Ko
            | Self::Ja
            | Self::ZhTw
            | Self::Ru => false,
        }
    }

    fn source(self) -> &'static str {
        match self {
            Self::En => include_str!("../locales/en/main.ftl"),
            Self::Es => include_str!("../locales/es/main.ftl"),
            Self::PtBr => include_str!("../locales/pt-BR/main.ftl"),
            Self::Fr => include_str!("../locales/fr/main.ftl"),
            Self::De => include_str!("../locales/de/main.ftl"),
            Self::It => include_str!("../locales/it/main.ftl"),
            Self::Pl => include_str!("../locales/pl/main.ftl"),
            Self::Tr => include_str!("../locales/tr/main.ftl"),
            Self::Ko => include_str!("../locales/ko/main.ftl"),
            Self::Ja => include_str!("../locales/ja/main.ftl"),
            Self::ZhTw => include_str!("../locales/zh-TW/main.ftl"),
            Self::Ru => include_str!("../locales/ru/main.ftl"),
        }
    }

    fn bundle(self) -> &'static Bundle {
        static EN: LazyLock<Bundle> = LazyLock::new(|| Language::En.load());
        static ES: LazyLock<Bundle> = LazyLock::new(|| Language::Es.load());
        static PT_BR: LazyLock<Bundle> = LazyLock::new(|| Language::PtBr.load());
        static FR: LazyLock<Bundle> = LazyLock::new(|| Language::Fr.load());
        static DE: LazyLock<Bundle> = LazyLock::new(|| Language::De.load());
        static IT: LazyLock<Bundle> = LazyLock::new(|| Language::It.load());
        static PL: LazyLock<Bundle> = LazyLock::new(|| Language::Pl.load());
        static TR: LazyLock<Bundle> = LazyLock::new(|| Language::Tr.load());
        static KO: LazyLock<Bundle> = LazyLock::new(|| Language::Ko.load());
        static JA: LazyLock<Bundle> = LazyLock::new(|| Language::Ja.load());
        static ZH_TW: LazyLock<Bundle> = LazyLock::new(|| Language::ZhTw.load());
        static RU: LazyLock<Bundle> = LazyLock::new(|| Language::Ru.load());
        match self {
            Self::En => &EN,
            Self::Es => &ES,
            Self::PtBr => &PT_BR,
            Self::Fr => &FR,
            Self::De => &DE,
            Self::It => &IT,
            Self::Pl => &PL,
            Self::Tr => &TR,
            Self::Ko => &KO,
            Self::Ja => &JA,
            Self::ZhTw => &ZH_TW,
            Self::Ru => &RU,
        }
    }

    fn load(self) -> Bundle {
        let locale: LanguageIdentifier = self.tag().parse().expect("valid language tag");
        let mut bundle = Bundle::new_concurrent(vec![locale]);
        bundle.set_use_isolating(false);
        let resource = FluentResource::try_new(self.source().into()).expect("valid Fluent catalog");
        bundle.add_resource(resource).expect("unique Fluent IDs");
        bundle
    }
}

pub(crate) fn text(language: Language, id: &str) -> String {
    format(language, id, &[])
}

pub(crate) fn format(language: Language, id: &str, args: &[(&str, &str)]) -> String {
    with_fallback(language.bundle(), id, &args.iter().copied().collect())
}

fn with_fallback(bundle: &Bundle, id: &str, args: &FluentArgs) -> String {
    render(bundle, id, args)
        .or_else(|| render(Language::En.bundle(), id, args))
        .unwrap_or_else(|| id.to_owned())
}

fn render(bundle: &Bundle, id: &str, args: &FluentArgs) -> Option<String> {
    let pattern = bundle.get_message(id)?.value()?;
    let mut errors = Vec::new();
    let value = bundle.format_pattern(pattern, Some(args), &mut errors);
    errors.is_empty().then(|| value.into_owned())
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use fluent_syntax::ast::{Entry, Expression, InlineExpression, PatternElement};

    use super::*;

    fn messages(language: Language) -> BTreeMap<&'static str, BTreeSet<&'static str>> {
        let resource = fluent_syntax::parser::parse(language.source()).unwrap();
        let mut messages = BTreeMap::new();
        for entry in resource.body {
            let message = match entry {
                Entry::Message(message) => message,
                Entry::Comment(_) | Entry::GroupComment(_) | Entry::ResourceComment(_) => continue,
                Entry::Term(_) | Entry::Junk { .. } => panic!("unexpected entry: {entry:?}"),
            };
            let id = message.id.name;
            assert!(message.attributes.is_empty(), "{id}: expected a value only");
            let mut variables = BTreeSet::new();
            for element in message.value.expect(id).elements {
                let PatternElement::Placeable { expression } = element else {
                    continue;
                };
                match expression {
                    Expression::Inline(InlineExpression::VariableReference { id }) => {
                        variables.insert(id.name);
                    }
                    Expression::Inline(InlineExpression::MessageReference { .. }) => {}
                    // Never silently overlook variables in a new kind of expression.
                    other => panic!("{id}: extend variable checks for {other:?}"),
                }
            }
            assert!(messages.insert(id, variables).is_none(), "duplicate {id}");
        }
        assert!(!messages.is_empty());
        messages
    }

    #[test]
    fn missing_or_broken_translations_use_english_with_the_same_arguments() {
        let mut bundle = Bundle::new_concurrent(vec!["es".parse().unwrap()]);
        let args = [("version", "1.2.3")].into_iter().collect();
        let english = "Version 1.2.3 available.";
        assert_eq!(with_fallback(&bundle, "update-available", &args), english);
        let broken = FluentResource::try_new("update-available = { $other }".into()).unwrap();
        bundle.add_resource(broken).unwrap();
        assert_eq!(with_fallback(&bundle, "update-available", &args), english);
        assert_eq!(with_fallback(&bundle, "missing", &args), "missing");
    }

    #[test]
    fn catalogs_parse_with_identical_ids_and_variables() {
        let english = messages(Language::En);
        for language in Language::ALL {
            assert_eq!(messages(language), english, "{language:?}");
        }
    }

    #[test]
    fn resolves_exact_and_regional_bcp47_tags() {
        assert_eq!(Language::from_tag("en"), Language::En);
        assert_eq!(Language::from_tag("es"), Language::Es);
        assert_eq!(Language::from_tag("es-MX"), Language::Es);
        assert_eq!(Language::from_tag(" ES_419 "), Language::Es);
        assert_eq!(Language::from_tag("en-GB"), Language::En);
        assert_eq!(Language::from_tag("pt-BR"), Language::PtBr);
        assert_eq!(Language::from_tag("pt_PT"), Language::PtBr);
        assert_eq!(Language::from_tag("fr-CA"), Language::Fr);
        assert_eq!(Language::from_tag("de-AT"), Language::De);
        assert_eq!(Language::from_tag("it-IT"), Language::It);
        assert_eq!(Language::from_tag("pl"), Language::Pl);
        assert_eq!(Language::from_tag("tr-TR"), Language::Tr);
        assert_eq!(Language::from_tag("ko-KR"), Language::Ko);
        assert_eq!(Language::from_tag("ja-JP"), Language::Ja);
        assert_eq!(Language::from_tag("zh-TW"), Language::ZhTw);
        assert_eq!(Language::from_tag("ru-RU"), Language::Ru);
        assert_eq!(Language::from_tag("sv-SE"), Language::DEFAULT);
        assert_eq!(Language::from_tag(""), Language::DEFAULT);
    }

    #[test]
    fn clock_format_matches_locale_metadata() {
        assert!(Language::En.uses_12_hour_clock());
        for language in [
            Language::Es,
            Language::PtBr,
            Language::Fr,
            Language::De,
            Language::It,
            Language::Pl,
            Language::Tr,
            Language::Ko,
            Language::Ja,
            Language::ZhTw,
            Language::Ru,
        ] {
            assert!(!language.uses_12_hour_clock(), "{language:?}");
        }
    }

    #[test]
    fn every_message_formats_without_errors_or_isolation_marks() {
        for language in Language::ALL {
            let bundle = language.bundle();
            for (id, variables) in messages(language) {
                let args = variables.into_iter().map(|name| (name, "42")).collect();
                let value = render(bundle, id, &args)
                    .unwrap_or_else(|| panic!("{language:?}: failed to format {id}"));
                assert!(!value.trim().is_empty(), "{language:?}: {id}");
                assert!(
                    !value.contains(['\u{2068}', '\u{2069}']),
                    "{language:?}: {id}"
                );
            }
        }
    }
}

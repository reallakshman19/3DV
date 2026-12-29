//! Companion `.att` / `.txt` attribute file parser for AVEVA PDMS/E3D exports.

use std::collections::HashMap;

use scene_ir::{PropertyEntry, PropertyValue};

#[derive(Debug, Default, Clone)]
pub struct AttributeMap {
    by_name: HashMap<String, Option<Vec<PropertyEntry>>>,
}

impl AttributeMap {
    pub fn get(&self, group_name: &str) -> Option<&[PropertyEntry]> {
        let key = normalize_name(group_name);
        self.by_name
            .get(&key)
            .and_then(|opt| opt.as_deref())
    }

    pub fn len(&self) -> usize {
        self.by_name.values().filter(|v| v.is_some()).count()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn extend_from_bytes(&mut self, bytes: &[u8]) {
        let text = decode_att_text(bytes);
        let mut stack: Vec<Option<String>> = Vec::new();

        for raw_line in text.lines() {
            let line = raw_line.trim();
            if line.is_empty()
                || line.starts_with('#')
                || line.starts_with("--")
                || line.starts_with("CADC_Attributes_File")
            {
                continue;
            }

            if let Some(rest) = strip_keyword(line, "NEW") {
                let raw_name = rest.trim().trim_matches('"').trim_matches('\'');
                let key = normalize_name(raw_name);
                if key.is_empty() {
                    stack.push(None);
                } else {
                    match self.by_name.get_mut(&key) {
                        None => {
                            self.by_name.insert(key.clone(), Some(Vec::new()));
                            stack.push(Some(key));
                        }
                        Some(slot) => {
                            *slot = None;
                            stack.push(None);
                        }
                    }
                }
                continue;
            }

            if line.eq_ignore_ascii_case("END") {
                stack.pop();
                continue;
            }

            let Some(Some(current_group)) = stack.last() else {
                continue;
            };

            for segment in line.split("&end&") {
                let part = segment.trim();
                if part.is_empty() {
                    continue;
                }
                if let Some((key, val_raw)) = split_key_value(part) {
                    if val_raw.eq_ignore_ascii_case("unset") || val_raw.is_empty() {
                        continue;
                    }
                    let clean_key = key.trim_start_matches(':').trim();
                    if clean_key.is_empty() {
                        continue;
                    }
                    let value = parse_typed_value(val_raw);
                    if let Some(Some(entries)) = self.by_name.get_mut(current_group) {
                        entries.push(PropertyEntry {
                            key: clean_key.to_string(),
                            value,
                        });
                    }
                }
            }
        }
    }
}

fn decode_att_text(bytes: &[u8]) -> String {
    if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
        let mut units = Vec::with_capacity((bytes.len() - 2) / 2);
        for chunk in bytes[2..].chunks_exact(2) {
            units.push(u16::from_le_bytes([chunk[0], chunk[1]]));
        }
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(bytes)
        .trim_start_matches('\u{feff}')
        .to_string()
}

fn normalize_name(name: &str) -> String {
    name.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_start_matches('/')
        .to_string()
}

fn strip_keyword<'a>(line: &'a str, kw: &str) -> Option<&'a str> {
    if line.len() <= kw.len() {
        return None;
    }
    let (head, tail) = line.split_at(kw.len());
    if head.eq_ignore_ascii_case(kw) && tail.starts_with(char::is_whitespace) {
        Some(tail.trim_start())
    } else {
        None
    }
}

fn split_key_value(line: &str) -> Option<(&str, &str)> {
    if let Some((k, v)) = line.split_once(":=") {
        let k = k.trim();
        if !k.is_empty() {
            return Some((k, v.trim()));
        }
    }
    if let Some((k, v)) = line.split_once('=') {
        let k = k.trim();
        if !k.is_empty() {
            return Some((k, v.trim()));
        }
    }
    None
}

fn parse_typed_value(raw: &str) -> PropertyValue {
    let trimmed = raw.trim();
    if trimmed.len() >= 2
        && ((trimmed.starts_with('\'') && trimmed.ends_with('\''))
            || (trimmed.starts_with('"') && trimmed.ends_with('"')))
    {
        return PropertyValue::String(trimmed[1..trimmed.len() - 1].to_string());
    }
    if trimmed.eq_ignore_ascii_case("true") {
        return PropertyValue::Bool(true);
    }
    if trimmed.eq_ignore_ascii_case("false") {
        return PropertyValue::Bool(false);
    }
    if let Ok(i) = trimmed.parse::<i64>() {
        return PropertyValue::Int(i);
    }
    if let Ok(f) = trimmed.parse::<f64>() {
        return PropertyValue::Float(f);
    }
    PropertyValue::String(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_nested_aveva_att_blocks() {
        let sample = br#"
CADC_Attributes_File v1.0 , start: NEW , end: END , name_end: := , sep: &end&
NEW /SITE-NORTH
    DESC := 'North Process Area'
    NEW /PIPE-100-A
        TYPE := PIPE &end& BORE := 150
        TEMP := 82.5
        INSULATED := true
        :CMPSUPTYPE := PG-B2-4
        EMPTY := unset
    END
END
"#;
        let mut map = AttributeMap::default();
        map.extend_from_bytes(sample);
        assert_eq!(map.len(), 2);

        let pipe_props = map.get("/PIPE-100-A").expect("pipe props missing");
        assert_eq!(pipe_props.len(), 5);
        assert_eq!(pipe_props[3].key, "INSULATED");
        assert_eq!(pipe_props[4].key, "CMPSUPTYPE");
        assert!(map.get("PIPE-100-A").is_some());
    }
}

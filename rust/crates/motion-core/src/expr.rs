//! Safe, deterministic, zero-eval recursive-descent mathematical expression evaluator.
use std::collections::HashMap;
#[derive(Debug, Clone, PartialEq)]
enum Tok {
    Num(f64),
    Ident(String),
    Plus,
    Minus,
    Star,
    Slash,
    Caret,
    LParen,
    RParen,
    Comma,
    Question,
    Colon,
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
    Ne,
}
fn tokenize(src: &str) -> Result<Vec<Tok>, String> {
    if src.len() > 4096 {
        return Err("Expression length limit".into());
    }
    let bytes = src.as_bytes();
    let mut out = Vec::new();
    let mut i = 0usize;
    while i < bytes.len() {
        let c = bytes[i] as char;
        if c.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if c.is_ascii_digit()
            || (c == '.' && i + 1 < bytes.len() && (bytes[i + 1] as char).is_ascii_digit())
        {
            let s = i;
            while i < bytes.len() && ((bytes[i] as char).is_ascii_digit() || bytes[i] == b'.') {
                i += 1;
            }
            if i < bytes.len() && (bytes[i] == b'e' || bytes[i] == b'E') {
                i += 1;
                if i < bytes.len() && (bytes[i] == b'+' || bytes[i] == b'-') {
                    i += 1;
                }
                while i < bytes.len() && (bytes[i] as char).is_ascii_digit() {
                    i += 1;
                }
            }
            let num: f64 = src[s..i]
                .parse()
                .map_err(|_| format!("Invalid number '{}'", &src[s..i]))?;
            if !num.is_finite() {
                return Err("Non-finite".to_string());
            }
            out.push(Tok::Num(num));
            continue;
        }
        if c.is_ascii_alphabetic() || c == '_' || c == '$' {
            let s = i;
            while i < bytes.len() {
                let ch = bytes[i] as char;
                if ch.is_ascii_alphanumeric() || ch == '_' || ch == '.' || ch == '$' {
                    i += 1;
                } else {
                    break;
                }
            }
            out.push(Tok::Ident(src[s..i].to_string()));
            continue;
        }
        let nxt = if i + 1 < bytes.len() {
            Some(bytes[i + 1] as char)
        } else {
            None
        };
        match (c, nxt) {
            ('<', Some('=')) => {
                out.push(Tok::Le);
                i += 2;
            }
            ('>', Some('=')) => {
                out.push(Tok::Ge);
                i += 2;
            }
            ('=', Some('=')) => {
                out.push(Tok::Eq);
                i += 2;
            }
            ('!', Some('=')) => {
                out.push(Tok::Ne);
                i += 2;
            }
            ('<', _) => {
                out.push(Tok::Lt);
                i += 1;
            }
            ('>', _) => {
                out.push(Tok::Gt);
                i += 1;
            }
            ('+', _) => {
                out.push(Tok::Plus);
                i += 1;
            }
            ('-', _) => {
                out.push(Tok::Minus);
                i += 1;
            }
            ('*', _) => {
                out.push(Tok::Star);
                i += 1;
            }
            ('/', _) => {
                out.push(Tok::Slash);
                i += 1;
            }
            ('^', _) => {
                out.push(Tok::Caret);
                i += 1;
            }
            ('(', _) => {
                out.push(Tok::LParen);
                i += 1;
            }
            (')', _) => {
                out.push(Tok::RParen);
                i += 1;
            }
            (',', _) => {
                out.push(Tok::Comma);
                i += 1;
            }
            ('?', _) => {
                out.push(Tok::Question);
                i += 1;
            }
            (':', _) => {
                out.push(Tok::Colon);
                i += 1;
            }
            _ => return Err(format!("Unexpected '{c}'")),
        }
    }
    if out.len() > 128 {
        return Err("Expression token limit".into());
    }
    let mut depth = 0i32;
    for token in &out {
        match token {
            Tok::LParen => depth += 1,
            Tok::RParen => depth -= 1,
            _ => {}
        }
        if depth > 24 {
            return Err("Expression depth limit".into());
        }
    }
    Ok(out)
}
struct Parser<'a> {
    toks: Vec<Tok>,
    pos: usize,
    vars: &'a HashMap<String, f64>,
    dry_run: bool,
}
impl<'a> Parser<'a> {
    fn peek(&self) -> Option<&Tok> {
        self.toks.get(self.pos)
    }
    fn bump(&mut self) -> Option<Tok> {
        if self.pos < self.toks.len() {
            let t = self.toks[self.pos].clone();
            self.pos += 1;
            Some(t)
        } else {
            None
        }
    }
    fn parse_ternary(&mut self) -> Result<f64, String> {
        let cond = self.parse_cmp()?;
        if matches!(self.peek(), Some(Tok::Question)) {
            self.bump();
            let a = self.parse_ternary()?;
            if !matches!(self.bump(), Some(Tok::Colon)) {
                return Err("Expected ':'".to_string());
            }
            let b = self.parse_ternary()?;
            Ok(if self.dry_run {
                1.0
            } else if cond != 0.0 {
                a
            } else {
                b
            })
        } else {
            Ok(cond)
        }
    }
    fn parse_cmp(&mut self) -> Result<f64, String> {
        let mut lhs = self.parse_add()?;
        while let Some(op) = self.peek().cloned() {
            match op {
                Tok::Lt | Tok::Le | Tok::Gt | Tok::Ge | Tok::Eq | Tok::Ne => {
                    self.bump();
                    let rhs = self.parse_add()?;
                    let ok = match op {
                        Tok::Lt => lhs < rhs,
                        Tok::Le => lhs <= rhs,
                        Tok::Gt => lhs > rhs,
                        Tok::Ge => lhs >= rhs,
                        Tok::Eq => (lhs - rhs).abs() < 1e-12,
                        Tok::Ne => (lhs - rhs).abs() >= 1e-12,
                        _ => false,
                    };
                    lhs = if self.dry_run {
                        1.0
                    } else if ok {
                        1.0
                    } else {
                        0.0
                    };
                }
                _ => break,
            }
        }
        Ok(lhs)
    }
    fn parse_add(&mut self) -> Result<f64, String> {
        let mut lhs = self.parse_mul()?;
        while let Some(op) = self.peek().cloned() {
            match op {
                Tok::Plus => {
                    self.bump();
                    let r = self.parse_mul()?;
                    if !self.dry_run {
                        lhs += r;
                    }
                }
                Tok::Minus => {
                    self.bump();
                    let r = self.parse_mul()?;
                    if !self.dry_run {
                        lhs -= r;
                    }
                }
                _ => break,
            }
        }
        Ok(lhs)
    }
    fn parse_mul(&mut self) -> Result<f64, String> {
        let mut lhs = self.parse_unary()?;
        while let Some(op) = self.peek().cloned() {
            match op {
                Tok::Star => {
                    self.bump();
                    let r = self.parse_unary()?;
                    if !self.dry_run {
                        lhs *= r;
                    }
                }
                Tok::Slash => {
                    self.bump();
                    let r = self.parse_unary()?;
                    if !self.dry_run {
                        lhs = if r.abs() < 1e-12 { 0.0 } else { lhs / r };
                    }
                }
                _ => break,
            }
        }
        Ok(lhs)
    }
    fn parse_unary(&mut self) -> Result<f64, String> {
        match self.peek() {
            Some(Tok::Plus) => {
                self.bump();
                self.parse_unary()
            }
            Some(Tok::Minus) => {
                self.bump();
                let v = self.parse_unary()?;
                Ok(if self.dry_run { 1.0 } else { -v })
            }
            _ => self.parse_pow(),
        }
    }
    fn parse_pow(&mut self) -> Result<f64, String> {
        let b = self.parse_primary()?;
        if matches!(self.peek(), Some(Tok::Caret)) {
            self.bump();
            let e = self.parse_unary()?;
            if self.dry_run {
                Ok(1.0)
            } else {
                let res = b.powf(e);
                Ok(if res.is_finite() { res } else { 0.0 })
            }
        } else {
            Ok(b)
        }
    }
    fn parse_primary(&mut self) -> Result<f64, String> {
        match self.bump() {
            Some(Tok::Num(v)) => Ok(v),
            Some(Tok::LParen) => {
                let v = self.parse_ternary()?;
                if !matches!(self.bump(), Some(Tok::RParen)) {
                    return Err("Expected ')'".to_string());
                }
                Ok(v)
            }
            Some(Tok::Ident(name)) => {
                if matches!(self.peek(), Some(Tok::LParen)) {
                    self.bump();
                    let mut args = Vec::new();
                    if !matches!(self.peek(), Some(Tok::RParen)) {
                        loop {
                            args.push(self.parse_ternary()?);
                            if matches!(self.peek(), Some(Tok::Comma)) {
                                self.bump();
                            } else {
                                break;
                            }
                        }
                    }
                    if !matches!(self.bump(), Some(Tok::RParen)) {
                        return Err(format!("Expected ')' after {name}"));
                    }
                    if self.dry_run {
                        validate_fn_arity(&name, args.len())?;
                        Ok(1.0)
                    } else {
                        eval_fn(&name, &args)
                    }
                } else if self.dry_run {
                    Ok(1.0)
                } else if name == "PI" {
                    Ok(std::f64::consts::PI)
                } else if name == "TAU" {
                    Ok(std::f64::consts::TAU)
                } else {
                    Ok(self.vars.get(&name).copied().unwrap_or(0.0))
                }
            }
            _ => Err("Unexpected token".to_string()),
        }
    }
}
fn validate_fn_arity(name: &str, argc: usize) -> Result<(), String> {
    let ok = match name {
        "abs" | "sqrt" | "sin" | "cos" | "tan" | "exp" | "log" | "floor" | "ceil" | "round" => {
            argc == 1
        }
        "min" | "max" | "pow" | "atan2" => argc == 2,
        "clamp" => argc == 3,
        _ => return Err(format!("Unknown fn '{name}'")),
    };
    if ok {
        Ok(())
    } else {
        Err(format!("Invalid arg count for fn '{name}'"))
    }
}
fn eval_fn(name: &str, args: &[f64]) -> Result<f64, String> {
    let val = match (name, args) {
        ("abs", [a]) => a.abs(),
        ("sqrt", [a]) => a.max(0.0).sqrt(),
        ("sin", [a]) => a.sin(),
        ("cos", [a]) => a.cos(),
        ("tan", [a]) => a.tan(),
        ("exp", [a]) => a.exp(),
        ("log", [a]) => a.max(1e-12).ln(),
        ("floor", [a]) => a.floor(),
        ("ceil", [a]) => a.ceil(),
        // Match Math.round: negative half ties go toward positive infinity.
        ("round", [a]) if a.fract() == -0.5 => a.ceil(),
        ("round", [a]) => a.round(),
        ("min", [a, b]) => a.min(*b),
        ("max", [a, b]) => a.max(*b),
        ("pow", [a, b]) => a.powf(*b),
        ("atan2", [y, x]) => y.atan2(*x),
        ("clamp", [_, lo, hi]) if !lo.is_finite() || !hi.is_finite() || lo > hi => {
            return Err("Invalid clamp bounds".into());
        }
        ("clamp", [x, lo, hi]) => x.clamp(*lo, *hi),
        _ => return Err(format!("Unknown fn '{name}'")),
    };
    Ok(if val.is_finite() { val } else { 0.0 })
}
pub fn validate_expr(src: &str) -> Result<(), String> {
    let toks = tokenize(src)?;
    if toks.is_empty() {
        return Err("Empty".to_string());
    }
    let empty = HashMap::new();
    let mut p = Parser {
        toks,
        pos: 0,
        vars: &empty,
        dry_run: true,
    };
    let _ = p.parse_ternary()?;
    if p.pos != p.toks.len() {
        return Err("Trailing tokens".to_string());
    }
    if src.contains("clamp") && !p.toks.iter().enumerate().any(|(i, t)| {
        matches!(t, Tok::Ident(name) if name != "PI" && name != "TAU" && !matches!(p.toks.get(i+1), Some(Tok::LParen)))
    }) {
        eval_expr(src, &empty)?;
    }
    Ok(())
}
pub fn extract_identifiers(src: &str) -> Result<Vec<String>, String> {
    let toks = tokenize(src)?;
    let mut out = Vec::new();
    for i in 0..toks.len() {
        if let Tok::Ident(name) = &toks[i] {
            let is_call = matches!(toks.get(i + 1), Some(Tok::LParen));
            if !is_call
                && name != "PI"
                && name != "TAU"
                && name != "sim_time_s"
                && name != "dt"
                && name != "sun_factor"
                && name != "sun_elevation_deg"
                && name != "sun_azimuth_deg"
                && !out.contains(name)
            {
                out.push(name.clone());
            }
        }
    }
    Ok(out)
}
pub fn eval_expr(src: &str, vars: &HashMap<String, f64>) -> Result<f64, String> {
    let toks = tokenize(src)?;
    if toks.is_empty() {
        return Err("Empty".to_string());
    }
    let mut p = Parser {
        toks,
        pos: 0,
        vars,
        dry_run: false,
    };
    let val = p.parse_ternary()?;
    if p.pos != p.toks.len() {
        return Err("Trailing tokens".to_string());
    }
    if !val.is_finite() {
        return Err("Non-finite".to_string());
    }
    Ok(val)
}

#[test]
fn clamp_domain_and_rounding_match_javascript() {
    let vars = HashMap::from([("lower".into(), 5.0)]);
    assert!(validate_expr("clamp(2,5,1)").is_err());
    assert!(eval_expr("clamp(2,lower,1)", &vars).is_err());
    assert_eq!(eval_expr("round(-1.5)", &vars), Ok(-1.0));
    assert_eq!(eval_expr("round(-1.6)", &vars), Ok(-2.0));
}

use std::{collections::BTreeMap, env, fs, io, path::Path, process};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn normalize_base_path(value: &str) -> Result<String> {
    if value.is_empty() || value == "/" { return Ok(String::new()); }
    let path = value.trim_end_matches('/');
    if !path.starts_with('/') || path[1..].split('/').any(|part| {
        part.is_empty() || part == "." || part == ".." ||
        !part.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
    }) {
        return Err("BASE_PATH must be an absolute URL path such as /rl-align-website".into());
    }
    Ok(path.to_owned())
}

fn escape_html(value: &str) -> String {
    value.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
        .replace('"', "&quot;").replace('\'', "&#39;")
}

fn read_config(path: &Path) -> Result<BTreeMap<String, String>> {
    let mut values = BTreeMap::new();
    for (index, line) in fs::read_to_string(path)?.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') { continue; }
        let (key, value) = line.split_once('=').ok_or_else(|| format!("Invalid config at line {}", index + 1))?;
        if values.insert(key.trim().to_owned(), value.trim().to_owned()).is_some() {
            return Err(format!("Duplicate config key: {}", key.trim()).into());
        }
    }
    Ok(values)
}

fn render(template: &str, values: &BTreeMap<String, String>) -> Result<String> {
    let mut output = String::new();
    let mut remaining = template;
    while let Some(start) = remaining.find("{{") {
        output.push_str(&remaining[..start]);
        remaining = &remaining[start + 2..];
        let end = remaining.find("}}").ok_or("Unclosed template variable")?;
        let key = remaining[..end].trim();
        let value = values.get(key).ok_or_else(|| format!("Unknown template variable: {}", key))?;
        output.push_str(&escape_html(value));
        remaining = &remaining[end + 2..];
    }
    output.push_str(remaining);
    Ok(output)
}

fn copy_assets(source: &Path, target: &Path) -> io::Result<()> {
    fs::create_dir_all(target)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        if entry.file_type()?.is_symlink() {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "Asset symlinks are not supported"));
        }
        let destination = target.join(entry.file_name());
        if entry.file_type()?.is_dir() { copy_assets(&entry.path(), &destination)?; }
        else { fs::copy(entry.path(), destination)?; }
    }
    Ok(())
}

fn build_stories(root: &Path, site: &BTreeMap<String, String>) -> Result<Vec<(String, String)>> {
    let dir = root.join("templates/stories");
    let layout = fs::read_to_string(dir.join("layout.html"))?;
    let index = fs::read_to_string(dir.join("index.html"))?;
    let entry = fs::read_to_string(dir.join("entry.html"))?;
    let mut folders = Vec::new();
    for item in fs::read_dir(&dir)? {
        let item = item?;
        if item.file_type()?.is_dir() { folders.push(item.path()); }
    }
    // Prefixes are permanent publication numbers, not positions in the archive.
    folders.sort();
    let mut pages = Vec::new();
    let mut entries = Vec::new();
    let mut numbers = std::collections::BTreeSet::new();
    let mut slugs = std::collections::BTreeSet::new();
    for folder in folders.iter().rev() {
        let name = folder.file_name().and_then(|s| s.to_str()).ok_or("Invalid story directory")?;
        let (number, slug) = name.split_once('-').ok_or("Expected NNN-story-slug")?;
        if number.len() != 3 || !number.bytes().all(|b| b.is_ascii_digit())
            || slug.is_empty() || !slug.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            || !numbers.insert(number) || !slugs.insert(slug) {
            return Err(format!("Invalid or duplicate story number or slug: {name}").into());
        }
        let mut meta = read_config(&folder.join("story.conf"))?;
        meta.insert("BASE_PATH".into(), site["BASE_PATH"].clone());
        meta.insert("NUMBER".into(), number.into());
        meta.insert("SLUG".into(), slug.into());
        let translated = folder.join("zh.html").is_file();
        let zh_link = if translated {
            r#"<a lang="zh-CN" hreflang="zh-CN" href="{{BASE_PATH}}/stories/{{SLUG}}/zh/">读中文版 <span aria-hidden="true">→</span></a>"#
        } else { "" };
        entries.push(render(&entry.replace("<!-- ZH_LINK -->", zh_link), &meta)?);
        for (file, lang, path, title) in [
            ("en.html", "en", "", "TITLE"),
            ("zh.html", "zh-CN", "/zh", "TITLE_ZH"),
        ] {
            if lang == "zh-CN" && !translated { continue; }
            let mut values = site.clone();
            values.extend(meta.clone());
            values.insert("STORY_LANG".into(), lang.into());
            values.insert("STORY_TITLE".into(), meta.get(title).ok_or_else(|| format!("Missing {title} for {slug}"))?.clone());
            let body = fs::read_to_string(folder.join(file))?;
            let html = render(&layout.replace("<!-- STORY -->", &body), &values)?;
            pages.push((format!("stories/{slug}{path}"), html));
        }
    }
    let mut values = site.clone();
    values.insert("STORY_LANG".into(), "en".into());
    values.insert("STORY_TITLE".into(), "Stories".into());
    let archive = render(&layout.replace("<!-- STORY -->", &index), &values)?;
    pages.push(("stories".into(), archive.replace("<!-- ENTRIES -->", &entries.concat())));
    Ok(pages)
}

fn build(root: &Path, check_only: bool) -> Result<()> {
    let mut values = read_config(&root.join("site.conf"))?;
    values.insert("BASE_PATH".to_owned(), normalize_base_path(&env::var("BASE_PATH").unwrap_or_default())?);
    for (key, path) in [("INSTALL_CUDA", "content/install-cuda.sh"), ("INSTALL_ROCM", "content/install-rocm.sh"), ("INSTALL_PYTHON", "content/install-python.sh")] {
        values.insert(key.to_owned(), fs::read_to_string(root.join(path))?);
    }
    let index = render(&fs::read_to_string(root.join("templates/index.html"))?, &values)?;
    let not_found = render(&fs::read_to_string(root.join("templates/404.html"))?, &values)?;
    let stories = build_stories(root, &values)?;
    for asset in ["stories.css", "stories.js", "postcard-2026.svg", "site.css", "site.js", "infinity.js", "rl-align-logo.png", "alignment-chrome.webp", "favicon.svg", "architecture.png", "architecture-overview.svg", "architecture-overview-mobile.svg", "fonts/hanken-grotesk-latin-variable.woff2", "fonts/OFL-Hanken-Grotesk.txt", "partners/vime.jpg", "partners/amd.svg", "partners/moore-threads.png", "partners/ascend.svg", "partners/areal.png"] {
        if !root.join("assets").join(asset).is_file() { return Err(format!("Missing asset: {}", asset).into()); }
    }
    if !check_only {
        let output = root.join("dist");
        fs::create_dir_all(&output)?;
        fs::write(output.join("index.html"), index)?;
        fs::write(output.join("404.html"), not_found)?;
        for (route, page) in stories {
            let directory = output.join(route);
            fs::create_dir_all(&directory)?;
            fs::write(directory.join("index.html"), page)?;
        }
        copy_assets(&root.join("assets"), &output.join("assets"))?;
        println!("Built RL-Align website → {}", output.display());
    } else { println!("Configuration, templates, and required assets are valid."); }
    Ok(())
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let command = args.first().map(String::as_str).unwrap_or("build");
    let result = match command {
        "build" | "check" if args.len() <= 1 => build(Path::new(env!("CARGO_MANIFEST_DIR")), command == "check"),
        "help" | "--help" | "-h" => { println!("RL-Align website\n\n  cargo run -- build   Generate dist/\n  cargo run -- check   Validate configuration and templates\n\nNo third-party Rust dependencies or Node build step required."); Ok(()) },
        _ => Err("Usage: cargo run -- [build|check|help]".into()),
    };
    if let Err(error) = result { eprintln!("Error: {}", error); process::exit(1); }
}

fn main() {
    let root = std::path::Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap())
        .join("vendor")
        .join("minhook");
    cc::Build::new()
        .include(root.join("include"))
        .include(root.join("src"))
        .include(root.join("src").join("hde"))
        .file(root.join("src").join("buffer.c"))
        .file(root.join("src").join("hook.c"))
        .file(root.join("src").join("trampoline.c"))
        .file(root.join("src").join("hde").join("hde32.c"))
        .file(root.join("src").join("hde").join("hde64.c"))
        .warnings(false)
        .compile("minhook");
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=vendor/minhook");
}


//! Native CLI inspector for GLB, RVM, and FBX files through `engine-core`.

use std::{env, fs, path::Path, process};

use engine_core::{EngineRegistry, LoadInput, LoadOptions};

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() {
        eprintln!("Usage: engine-cli <primary-file> [companion-file ...]");
        eprintln!("Examples:");
        eprintln!("  engine-cli plant.glb");
        eprintln!("  engine-cli plant.rvm plant.att");
        eprintln!("  engine-cli plant.fbx");
        process::exit(1);
    }

    let primary_path = Path::new(&args[0]);
    let primary_bytes = fs::read(primary_path).unwrap_or_else(|e| {
        eprintln!("Failed to read {}: {e}", primary_path.display());
        process::exit(1);
    });
    let primary_name = primary_path.file_name().and_then(|s| s.to_str());

    let mut companions_owned = Vec::new();
    for path_str in args.iter().skip(1) {
        let p = Path::new(path_str);
        let bytes = fs::read(p).unwrap_or_else(|e| {
            eprintln!("Failed to read companion {}: {e}", p.display());
            process::exit(1);
        });
        let name = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(path_str)
            .to_string();
        companions_owned.push((name, bytes));
    }

    let companion_refs: Vec<(&str, &[u8])> = companions_owned
        .iter()
        .map(|(n, b)| (n.as_str(), b.as_slice()))
        .collect();

    let input = LoadInput {
        primary: &primary_bytes,
        primary_name,
        companions: &companion_refs,
    };

    let registry = EngineRegistry::with_defaults();
    println!("Compiled formats: {:?}", registry.supported_formats());

    let (ir, packed) = registry
        .load_and_pack(&input, &LoadOptions::default())
        .unwrap_or_else(|e| {
            eprintln!("Import failed: {e}");
            process::exit(2);
        });

    println!(
        "Loaded [{}] -> {} nodes, {} unique meshes ({} tris), {} draw instances ({} instanced tris), {} GPU chunks",
        packed.stats.source_format,
        packed.stats.node_count,
        packed.stats.mesh_count,
        packed.stats.unique_triangles,
        packed.stats.instance_count,
        packed.stats.instanced_triangles,
        packed.chunks.len(),
    );
    println!("World origin (f64 meters): {:?}", packed.world_origin);
    if let Some(aabb) = packed.world_aabb {
        println!("World AABB min={:?} max={:?}", aabb.min, aabb.max);
    }

    for node in ir.nodes.iter().take(10) {
        let props = ir.node_properties(node.id);
        if !props.is_empty() {
            println!(
                "  Node #{} ({}) props: {}",
                node.id,
                node.name,
                serde_json::to_string(props).unwrap_or_default()
            );
        }
    }
}

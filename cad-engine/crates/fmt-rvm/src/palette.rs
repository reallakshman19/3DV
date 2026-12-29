//! Built-in AVEVA PDMS default color table fallback + material helper.

use scene_ir::{AlphaModeIr, MaterialIr};

pub fn default_pdms_rgb(index: u32) -> [f32; 3] {
    let (r, g, b): (u8, u8, u8) = match index % 16 {
        0 => (190, 195, 200),
        1 => (210, 210, 210),
        2 => (215, 55, 55),
        3 => (235, 145, 45),
        4 => (235, 215, 60),
        5 => (65, 175, 85),
        6 => (65, 185, 195),
        7 => (65, 115, 215),
        8 => (150, 85, 195),
        9 => (160, 115, 75),
        10 => (240, 240, 240),
        11 => (225, 115, 155),
        12 => (135, 195, 95),
        13 => (85, 155, 155),
        14 => (125, 145, 175),
        _ => (150, 150, 155),
    };
    [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0]
}

pub fn material_from_rgb(name: String, rgb: [f32; 3], alpha: f32) -> MaterialIr {
    let is_blend = alpha < 0.99;
    MaterialIr {
        name,
        base_color: [rgb[0], rgb[1], rgb[2], alpha],
        metallic: 0.25,
        roughness: 0.55,
        double_sided: false,
        alpha_mode: if is_blend {
            AlphaModeIr::Blend
        } else {
            AlphaModeIr::Opaque
        },
    }
}

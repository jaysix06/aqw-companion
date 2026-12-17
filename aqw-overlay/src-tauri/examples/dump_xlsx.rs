//! Dev tool: dump every tab of an .xlsx as text, one cell per line with its address.
//! cargo run --example dump_xlsx -- <file.xlsx> <out-dir>
use calamine::{open_workbook_auto, Data, Reader};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (file, out) = (&args[1], std::path::Path::new(&args[2]));
    std::fs::create_dir_all(out).unwrap();
    let mut wb = open_workbook_auto(file).expect("open");
    let names = wb.sheet_names().to_vec();
    let mut index = String::new();
    for (i, name) in names.iter().enumerate() {
        let range = match wb.worksheet_range(name) { Ok(r) => r, Err(e) => { index.push_str(&format!("{i}\t{name}\tERR {e}\n")); continue; } };
        let merged = 0;
        let (h, w) = range.get_size();
        index.push_str(&format!("{i}\t{name}\t{h}x{w}\tstart={:?}\tmerged={merged}\n", range.start()));
        let mut text = String::new();
        let (r0, c0) = range.start().unwrap_or((0, 0));
        for (r, row) in range.rows().enumerate() {
            for (c, cell) in row.iter().enumerate() {
                let v = match cell { Data::Empty => continue, Data::String(s) => s.replace('\n', " / "), other => other.to_string() };
                if v.trim().is_empty() { continue; }
                let col = (c as u32 + c0) as usize;
                let letters = if col < 26 { ((b'A' + col as u8) as char).to_string() } else { format!("{}{}", (b'A' + (col / 26 - 1) as u8) as char, (b'A' + (col % 26) as u8) as char) };
                text.push_str(&format!("{letters}{}\t{v}\n", r as u32 + r0 + 1));
            }
        }
        let safe: String = name.chars().map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' { c } else { '_' }).collect();
        std::fs::write(out.join(format!("{i:02} {safe}.txt")), text).unwrap();
    }
    std::fs::write(out.join("_index.txt"), index).unwrap();
}

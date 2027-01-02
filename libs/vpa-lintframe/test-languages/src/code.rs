use oxc_allocator::Allocator;
use oxc_ast::{AstKind, AstType};
use oxc_ast_visit::Visit;
use oxc_parser::Parser;
use oxc_span::{GetSpan, LabeledSpan, SourceType};
use vpa_lintframe::tree::{
    Builder, Document, Language, Named, Shape, Source, SyntaxError, Type, camel_case,
};

const KINDS: [AstType; 5] = [
    AstType::Program,
    AstType::VariableDeclarator,
    AstType::CallExpression,
    AstType::StringLiteral,
    AstType::BindingIdentifier,
];

struct Writer(Builder<Named>);

impl Writer {
    fn code_of(kind: AstKind<'_>) -> Option<u16> {
        KINDS
            .iter()
            .position(|listed| *listed == kind.ty())
            .and_then(|code| u16::try_from(code).ok())
    }
}

impl<'a> Visit<'a> for Writer {
    fn enter_node(&mut self, kind: AstKind<'a>) {
        if let Some(code) = Self::code_of(kind).filter(|code| *code != 0) {
            let span = kind.span();
            let text = match kind {
                AstKind::StringLiteral(literal) => Some(literal.value.display().to_string()),
                _ => None,
            };
            self.0.open(
                Named::new(code).with(&text),
                span.start as usize..span.end as usize,
            );
        }
    }

    fn leave_node(&mut self, kind: AstKind<'a>) {
        if Self::code_of(kind).is_some_and(|code| code != 0) {
            self.0.close();
        }
    }
}

pub struct Code;

impl Language for Code {
    const NAME: &'static str = "code";
    const EXTENSIONS: &'static [&'static str] = &["ts"];
    type Document = Document<Named>;

    fn kinds() -> Vec<Shape> {
        KINDS
            .iter()
            .map(|kind| {
                let text = Type::Optional(Box::new(Type::Text));
                Shape::new(camel_case(&format!("{kind:?}")), [("text", text)])
            })
            .collect()
    }

    fn read(raw: &str) -> Result<Self::Document, SyntaxError> {
        let source = Source::new(raw);
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, &source.text, SourceType::ts()).parse();
        if let Some(problem) = parsed.diagnostics.first() {
            let at = problem.labels.first().map_or(0, LabeledSpan::offset);
            return Err(SyntaxError {
                at: at as usize,
                message: problem.to_string(),
            });
        }
        let root = Named::new(0).with(&None::<String>);
        let mut writer = Writer(Builder::new(root, 0..source.text.len(), 0));
        writer.visit_program(&parsed.program);
        let tree = writer.0.finish();
        drop(parsed);
        Ok(Document { source, tree })
    }
}

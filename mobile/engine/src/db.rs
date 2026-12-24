//! The prompts of the chosen folder, in the shape the resolver looks them up for `{{include:...}}`.
pub struct Prompt {
    pub id: String,
    pub text: String,
    pub category: String,
}

pub struct Database {
    prompts: std::sync::Arc<Vec<Prompt>>,
}

impl Database {
    pub fn new(prompts: Vec<Prompt>) -> Self {
        Self { prompts: std::sync::Arc::new(prompts) }
    }

    pub fn get_prompts(&self) -> Result<std::sync::Arc<Vec<Prompt>>, String> {
        Ok(self.prompts.clone())
    }
}

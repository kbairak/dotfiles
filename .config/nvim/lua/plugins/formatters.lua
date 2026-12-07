return {
  {
    "mason-org/mason.nvim",
    opts = {
      ensure_installed = {
        "stylua",
        "ruff",
        "black",
        "isort",
        "prettierd",
        "typescript-language-server",
      },
    },
  },
  {
    "stevearc/conform.nvim",
    opts = {
      formatters = {
        ["markdownlint-cli2"] = {
          args = {
            "--config",
            vim.fn.expand("~/.markdownlint-cli2.yaml"),
            "--fix",
            "$FILENAME",
          },
        },
      },
      formatters_by_ft = {
        python = { "ruff_format", "ruff_fix" },
        json = { "jq" },
        javascript = { "prettierd" },
        javascriptreact = { "prettierd" },
        typescript = { "prettierd" },
        typescriptreact = { "prettierd" },
        go = { "gofumpt", "gci" },
        markdown = { "markdownlint-cli2", "prettierd" },
        ["markdown.mdx"] = { "markdownlint-cli2", "prettierd" },
        -- sql = { "sqruff fix" },
      },
    },
  },
  {
    "mfussenegger/nvim-lint",
    opts = {
      linters = {
        ["markdownlint-cli2"] = {
          args = {
            "--config",
            vim.fn.expand("~/.markdownlint-cli2.yaml"),
            "-",
          },
        },
      },
    },
  },
}

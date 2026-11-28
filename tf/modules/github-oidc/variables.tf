terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

variable "create_oidc_provider" {
  description = "Set false if the account already has a GitHub OIDC provider registered"
  type        = bool
  default     = true
}

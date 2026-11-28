resource "aws_iam_openid_connect_provider" "github" {
  count           = var.create_oidc_provider ? 1 : 0
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
}

# AWS ignores OIDC thumbprints for known providers; the value above is the
# historic GitHub root thumbprint kept for schema compatibility.

data "aws_iam_openid_connect_provider" "github" {
  count = var.create_oidc_provider ? 0 : 1
  url   = "https://token.actions.githubusercontent.com"
}

removed {
  from = aws_iam_role_policy.deploy

  lifecycle {
    destroy = false
  }
}

removed {
  from = aws_iam_role.deploy

  lifecycle {
    destroy = false
  }
}

removed {
  from = aws_iam_role_policy.plan

  lifecycle {
    destroy = false
  }
}

removed {
  from = aws_iam_role.plan

  lifecycle {
    destroy = false
  }
}

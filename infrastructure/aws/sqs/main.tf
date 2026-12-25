terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

variable "aws_region" {
  description = "AWS region for the service queues."
  type        = string
  default     = "ap-southeast-1"
}

variable "name_prefix" {
  description = "Prefix used for the SQS queue names."
  type        = string
  default     = "orderflow"
}

resource "aws_sqs_queue" "inventory_requests_dlq" {
  name                      = "${var.name_prefix}-inventory-requests-dlq"
  message_retention_seconds = 1209600
}

resource "aws_sqs_queue" "order_results_dlq" {
  name                      = "${var.name_prefix}-order-results-dlq"
  message_retention_seconds = 1209600
}

resource "aws_sqs_queue" "inventory_requests" {
  name                       = "${var.name_prefix}-inventory-requests"
  visibility_timeout_seconds = 120
  receive_wait_time_seconds  = 20
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.inventory_requests_dlq.arn
    maxReceiveCount     = 5
  })
}

resource "aws_sqs_queue" "order_results" {
  name                       = "${var.name_prefix}-order-results"
  visibility_timeout_seconds = 120
  receive_wait_time_seconds  = 20
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.order_results_dlq.arn
    maxReceiveCount     = 5
  })
}

output "inventory_requests_queue_url" {
  value = aws_sqs_queue.inventory_requests.url
}

output "order_results_queue_url" {
  value = aws_sqs_queue.order_results.url
}

# Order and inventory SQS queues

Provision the standard queues and dead-letter queues with Terraform:

```sh
terraform -chdir=infrastructure/aws/sqs init
terraform -chdir=infrastructure/aws/sqs apply
```

Set the resulting queue URLs and region in both service `.env` files. The
order-service role needs `sqs:SendMessage` for the inventory request queue and
`sqs:ReceiveMessage` and `sqs:DeleteMessage` for the order result queue. The
inventory-service role needs the inverse permissions.

Apply `infrastructure/docker/mysql/init/07-order-outbox.sql` to the existing
MySQL instance before starting either service. The SQL file is also mounted as
an initialization script for a fresh local MySQL volume.

SQS standard queues can redeliver messages, so both consumers persist
idempotent results before deleting messages. Inspect and redrive messages in
each dead-letter queue after correcting the cause of repeated failures.

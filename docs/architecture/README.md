# Architecture diagrams

These SVG files are separate, editable service diagrams. The service diagrams show the proposed AWS hosting placement for each current microservice. The combined view shows the proposed deployment topology for the whole project.

## Current system · draw.io

Open [orderflow-current-system.drawio](orderflow-current-system.drawio) in [draw.io / diagrams.net](https://app.diagrams.net/) for the existing local-plus-AWS architecture. It shows the browser and four Node services, the saga queues and DLQs, Docker MySQL databases, and S3 image storage. The AWS deployment diagrams below are a separate target design.

## AWS deployment target

![Orderflow proposed AWS deployment](aws-target.svg)

## Service views

### Auth service

![Auth service on ECS Fargate with Amazon RDS and Secrets Manager](auth-service-aws.svg)

### Inventory service

![Inventory service with Amazon SQS, Amazon S3, Amazon RDS, and ECS Fargate](inventory-service-aws.svg)

### Order service

![Order service with Amazon SQS, Amazon RDS, and ECS Fargate](order-service-aws.svg)

### Payment service

![Payment service with Amazon SQS, Amazon RDS, and ECS Fargate](payment-service-aws.svg)

## Icon source

The service symbols in `icons/` come from the official [AWS Architecture Icons package](https://aws.amazon.com/architecture/icons/), release dated July 31, 2026. The diagrams distinguish AWS deployment targets from the current local setup: application containers and RDS are proposed, while local development currently runs the Node services on the host and MySQL in Docker.
